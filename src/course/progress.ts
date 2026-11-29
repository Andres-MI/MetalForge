/**
 * Course progress DERIVED from what the profile already stores: best stars per game+level (`levels`), the
 * course records (`course`), the arcade records of older profiles (`arcadeBest`) and the placement test.
 * Nothing here keeps state of its own, so an old blob without the new keys just reads as "start of the course".
 *
 * Stars of a level, in order of trust:
 *  - the stored best (`levels`), exact;
 *  - the placement test: the learn levels it proves (`placementCredit`) count as two stars; never the arcade;
 *  - a learn level is also met when the arcade of the same skill was cleared with two stars at that level or above.
 */
import { GAMES } from '../game/registry';
import { readBest, readMastery } from '../game/progressBlob';
import { MAX_LEVEL } from '../exercises/common';
import { readCourse, readLevels, type CourseBlob } from './blob';
import { placementCredit } from './placement';
import { dailyStatus, type DailyStatus } from './review';
import { allModules } from './data';
import type { BossStep, Course, CourseModule, PlayStep, Step } from './types';

export type UnlockReason = 'start' | 'requires' | 'placement' | 'manual';

export interface StepStatus {
  /** "rhythm:learn". */
  key: string;
  id: Step['id'];
  kind: Step['kind'];
  label: string;
  done: boolean;
  /** Can be started from the course screen. */
  open: boolean;
  /** 0..1: how much of the step is done (goals met / goals). */
  progress: number;
  /** Learn and practice: the level to play next (first goal not met, or the last one). */
  level?: number;
  game?: string;
}

export interface ModuleStatus {
  module: CourseModule;
  unlocked: boolean;
  reason: UnlockReason | null;
  /** Boss passed (or, for Preparación, tuned and calibrated). */
  complete: boolean;
  /** Aprender is done (every level of it): the boss opens with it AND the practice. */
  learnDone: boolean;
  /** The practice step is done: this is what opens the next module. */
  practiceDone: boolean;
  steps: StepStatus[];
  /** 0..1 over the steps. */
  progress: number;
}

export interface NextStep {
  moduleId: string;
  stepId: Step['id'];
  /** Set when the recommendation is a way back after `PRACTICE_FAILS` failed Practicar rounds (see `remedyFor`), not the next step in order. */
  remedy?: boolean;
  /** "Ritmo · Practicar". */
  label: string;
  level?: number;
  game?: string;
}

export interface CourseState {
  course: Course;
  /** The advanced round (see the header of data.ts), one status per advanced module in course order. */
  advanced: ModuleStatus[];
  /** The daily review: how much is due and whether today's is done. Only filled when the context carries `now` (else nothing is due). */
  daily: DailyStatus;
  modules: ModuleStatus[];
  /** Ids of the modules that are open, in course order. */
  unlocked: string[];
  next: NextStep | null;
}

export interface CourseContext {
  /** The latency was measured (settings.latencyOffset is set). */
  calibrated: boolean;
  /** Development and test flag: every module counts as opened by hand. */
  open?: boolean;
  /** Current time (ms): turns on the daily review status (`CourseState.daily`). Left out in the pure tests of the course. */
  now?: number;
}

/** What the course screen says once the whole course (basic and advanced) is complete: it leads to Canciones and Turbo. */
export const COURSE_DONE = 'Curso completo: Canciones (C) y Turbo (T).';
/** The same for screens without those keys (results, bridges): the hall has both machines. */
export const COURSE_DONE_SHORT = 'Curso completo: prueba Canciones y Turbo en el salón.';

/** Practicar failed this many times in a row (rounds under two stars at its level): "Siguiente paso" stops repeating it and sends the player back. */
export const PRACTICE_FAILS = 3;

const STEP_LABEL: Record<string, string> = { learn: 'Aprender', practice: 'Practicar', review: 'Repasar', boss: 'Jefe' };

/** Stars the profile credits at a level of a game (0 = nothing). */
export function starsAt(blob: unknown, gameId: string, level: number): number {
  const def = GAMES[gameId];
  if (!def) return 0;
  const stored = readLevels(blob)[`${gameId}:${level}`]?.stars ?? 0;
  const placed = readCourse(blob).placement?.skills[def.skill] ?? 0;
  const virtual = def.mode === 'learn' && level <= placementCredit(def.skill, placed) ? 2 : 0;
  return Math.max(stored, virtual);
}

function goalsMet(blob: unknown, step: PlayStep): number {
  const arcade = Object.values(GAMES).find((g) => g.skill === GAMES[step.game]?.skill && g.mode === 'practice');
  let met = 0;
  for (const goal of step.goals) {
    let ok = starsAt(blob, step.game, goal.level) >= goal.minStars;
    if (!ok && step.kind === 'learn' && arcade) for (let l = goal.level; l <= MAX_LEVEL && !ok; l++) ok = starsAt(blob, arcade.id, l) >= 2;
    if (ok) met++;
  }
  return met;
}

function firstUnmetLevel(blob: unknown, step: PlayStep): number {
  const arcade = Object.values(GAMES).find((g) => g.skill === GAMES[step.game]?.skill && g.mode === 'practice');
  for (const goal of step.goals) {
    let ok = starsAt(blob, step.game, goal.level) >= goal.minStars;
    if (!ok && step.kind === 'learn' && arcade) for (let l = goal.level; l <= MAX_LEVEL && !ok; l++) ok = starsAt(blob, arcade.id, l) >= 2;
    if (!ok) return goal.level;
  }
  return step.goals[step.goals.length - 1].level;
}


/**
 * Practicar failed `PRACTICE_FAILS` times in a row at its level: instead of "repeat it" (forever), the recommendation sends the player back
 * to the module's Repasar (if it has not been done) or to Aprender at the level it is on (its last one when it is done), and goes back to Practicar once
 * the player has played that after the last failure. Null when it does not apply.
 */
function remedyFor(blob: unknown, rec: CourseBlob, ms: ModuleStatus, st: StepStatus): NextStep | null {
  if (st.kind !== 'practice' || st.level === undefined || !st.game) return null;
  const last = readLevels(blob)[`${st.game}:${st.level}`];
  if (!last || (last.fails ?? 0) < PRACTICE_FAILS) return null;
  const review = ms.steps.find((s) => s.kind === 'review');
  if (review && review.open && !review.done && (rec.steps[review.key]?.at ?? 0) <= last.at) {
    return { moduleId: ms.module.id, stepId: 'review', remedy: true, label: `${ms.module.title} · Repasar (Practicar sale mal)` };
  }
  const learn = ms.steps.find((s) => s.kind === 'learn');
  if (learn?.game && learn.level !== undefined) {
    const twin = readLevels(blob)[`${learn.game}:${learn.level}`];
    if ((twin?.at ?? 0) <= last.at) return { moduleId: ms.module.id, stepId: 'learn', remedy: true, label: `${ms.module.title} · Aprender (refuerzo)`, level: learn.level, game: learn.game };
  }
  return null;
}

/** Any level of the module's skill from `firstLevel` up has a record (an advanced review needs something played from its own levels, not just the basic ones). */
function playedFrom(blob: unknown, skill: CourseModule['skill'], firstLevel: number): boolean {
  return Object.keys(readLevels(blob)).some((k) => {
    const [game, level] = k.split(':');
    return GAMES[game]?.skill === skill && Number(level) >= firstLevel;
  });
}

export function deriveCourse(course: Course, blob: unknown, ctx: CourseContext): CourseState {
  const rec: CourseBlob = readCourse(blob);
  const practiceDone = new Map<string, boolean>();
  for (const m of allModules(course)) {
    const p = m.steps.find((s): s is PlayStep => s.kind === 'practice');
    practiceDone.set(m.id, !!p && goalsMet(blob, p) === p.goals.length);
  }

  const fresh = !rec.tuner && Object.keys(readLevels(blob)).length === 0;
  const statusOf = (m: CourseModule, reason: UnlockReason | null): ModuleStatus => {
    const unlocked = reason !== null;
    const learnStep = m.steps.find((s): s is PlayStep => s.kind === 'learn');
    const learnDone = !!learnStep && goalsMet(blob, learnStep) === learnStep.goals.length;
    const steps: StepStatus[] = m.steps.map((s): StepStatus => {
      const key = `${m.id}:${s.id}`;
      if (s.kind === 'tool') {
        const done = s.id === 'tuner' ? rec.tuner : ctx.calibrated;
        return { key, id: s.id, kind: s.kind, label: s.label, done, open: true, progress: done ? 1 : 0 };
      }
      if (s.kind === 'learn' || s.kind === 'practice') {
        const met = goalsMet(blob, s);
        return { key, id: s.id, kind: s.kind, label: STEP_LABEL[s.id], done: met === s.goals.length, open: unlocked, progress: met / s.goals.length, level: firstUnmetLevel(blob, s), game: s.game };
      }
      if (s.kind === 'review') {
        const done = (rec.steps[key]?.stars ?? 0) >= s.minStars;
        const anyPlay = playedFrom(blob, m.skill, learnStep?.goals[0].level ?? 1) || (m.tier !== 'advanced' && m.skill !== null && (rec.placement?.skills[m.skill] ?? 0) > 0);
        return { key, id: s.id, kind: s.kind, label: STEP_LABEL.review, done, open: unlocked && anyPlay, progress: done ? 1 : 0 };
      }
      const done = (rec.steps[key]?.stars ?? 0) >= (s as BossStep).passStars;
      return { key, id: s.id, kind: s.kind, label: STEP_LABEL.boss, done, open: unlocked && !!practiceDone.get(m.id) && learnDone, progress: done ? 1 : 0 };
    });
    const complete = m.skill === null ? steps.every((s) => s.done) : !!steps.find((s) => s.id === 'boss')?.done;
    return { module: m, unlocked, reason, complete, learnDone, practiceDone: !!practiceDone.get(m.id), steps, progress: steps.reduce((a, s) => a + s.progress, 0) / steps.length };
  };

  const modules: ModuleStatus[] = course.modules.map((m) => {
    let reason: UnlockReason | null = null;
    if (m.requires.length === 0) reason = 'start';
    else if (m.requires.every((r) => practiceDone.get(r))) reason = 'requires';
    else if (m.skill && (rec.placement?.skills[m.skill] ?? 0) >= 1) reason = 'placement';
    else if (rec.manual.includes(m.id) || ctx.open) reason = 'manual';
    return statusOf(m, reason);
  });

  // The advanced round: a module opens when the BOSS of every module in `requiresComplete` was passed (basic or advanced, listed earlier), or by hand.
  const complete = new Set(modules.filter((m) => m.complete).map((m) => m.module.id));
  const advanced: ModuleStatus[] = [];
  for (const m of course.advanced) {
    let reason: UnlockReason | null = null;
    if ((m.requiresComplete ?? []).every((r) => complete.has(r))) reason = 'requires';
    else if (rec.manual.includes(m.id) || ctx.open) reason = 'manual';
    const ms = statusOf(m, reason);
    if (ms.complete) complete.add(m.id);
    advanced.push(ms);
  }

  let next: NextStep | null = null;
  for (const ms of [...modules, ...advanced]) {
    if (!ms.unlocked || ms.complete) continue;
    if (ms.module.skill === null && !fresh) continue;
    const st = ms.steps.find((s) => !s.done && s.open);
    if (!st) continue;
    next = remedyFor(blob, rec, ms, st) ?? { moduleId: ms.module.id, stepId: st.id, label: `${ms.module.title} · ${st.label}`, level: st.level, game: st.game };
    break;
  }
  const unlocked = modules.filter((m) => m.unlocked).map((m) => m.module.id);
  const skills = modules.filter((m) => m.unlocked && m.module.skill !== null).map((m) => m.module.skill!);
  const daily = ctx.now === undefined ? { due: 0, doneToday: false, pending: false } : dailyStatus(readMastery(blob), ctx.now, skills, rec.review?.lastAt);
  return { course, daily, modules, advanced, unlocked, next };
}

/** Every module status of a state: the basic course and then the advanced round. */
export const allStatuses = (state: CourseState): ModuleStatus[] => [...state.modules, ...state.advanced];

/** Modules that are open in `after` and were not in `before` (what a result just unlocked), advanced ones included. */
export function newlyUnlocked(before: CourseState, after: CourseState): CourseModule[] {
  const was = new Set(allStatuses(before).filter((m) => m.unlocked).map((m) => m.module.id));
  return allStatuses(after).filter((m) => m.unlocked && !was.has(m.module.id)).map((m) => m.module);
}

/** Modules whose boss was passed in `after` but not in `before`. */
export function newlyCompleted(before: CourseState, after: CourseState): CourseModule[] {
  const was = new Set(allStatuses(before).filter((m) => m.complete).map((m) => m.module.id));
  return allStatuses(after).filter((m) => m.complete && !was.has(m.module.id)).map((m) => m.module);
}

/** The skills of the open modules (what review and Turbo may draw from). */
export function unlockedSkills(state: CourseState): NonNullable<CourseModule['skill']>[] {
  return state.modules.filter((m) => m.unlocked && m.module.skill !== null).map((m) => m.module.skill!);
}

/** Highest level with stars in a game (0 = never played), counting placement credit. */
export function highestCleared(blob: unknown, gameId: string): number {
  let best = 0;
  for (let l = 1; l <= MAX_LEVEL; l++) if (starsAt(blob, gameId, l) >= 1) best = l;
  return best;
}

type SkillOf = NonNullable<CourseModule['skill']>;

/**
 * The highest level a review may draw from per skill: the highest one the player has cleared (at least 2), never a step beyond. Once the advanced
 * module of a skill is open, the highest level PLAYED there counts too (an advanced level played without stars still left items to review).
 */
export function reviewLevelCaps(blob: unknown, state: CourseState, skills: SkillOf[]): Partial<Record<SkillOf, number>> {
  const levels = readLevels(blob);
  const caps: Partial<Record<SkillOf, number>> = {};
  for (const skill of skills) {
    const games = Object.values(GAMES).filter((g) => g.skill === skill);
    let cap = Math.max(2, Math.min(MAX_LEVEL, Math.max(...games.map((g) => highestCleared(blob, g.id)))));
    if (state.advanced.some((m) => m.unlocked && m.module.skill === skill)) {
      for (const k of Object.keys(levels)) {
        const [game, level] = k.split(':');
        if (GAMES[game]?.skill === skill) cap = Math.max(cap, Math.min(MAX_LEVEL, Number(level)));
      }
    }
    caps[skill] = cap;
  }
  return caps;
}

export interface GameBest {
  /** Highest level played, with its best stars. */
  level: number;
  stars: number;
  /** Best arcade score at that level (null for learn games or when none). */
  score: number | null;
}

/** What the hub shows for a game: the highest level played (stored records only) and its best stars and points. */
export function bestFor(blob: unknown, gameId: string): GameBest | null {
  const levels = readLevels(blob);
  let best: GameBest | null = null;
  for (let l = 1; l <= MAX_LEVEL; l++) {
    const rec = levels[`${gameId}:${l}`];
    const score = readBest(blob, gameId, l)?.score ?? null;
    if (!rec && score === null) continue;
    best = { level: l, stars: rec?.stars ?? 0, score };
  }
  return best;
}
