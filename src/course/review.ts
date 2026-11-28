/**
 * Daily review ("Repaso de hoy") and the module review step: pure planning, the clock is always passed in.
 *
 * How it picks, in order:
 *  1. Items: `pickForReview` (src/progress) over the mastery of each open skill: the weakest CURRENT strength first
 *     (strength fades with time, so "most forgotten" and "weakest" are the same ranking), below a 0.85 threshold.
 *  2. Rounds: one round per skill, most urgent skill first (`skillUrgency`: MEAN of 1 - strength of its picked items, plus a bonus for the
 *     days since the skill was last seen, so a skill with few weak items is not buried under one with many: the first version added up the
 *     items and Ritmo never came up in 21 days of daily reviews); when there are
 *     fewer rounds than `minRounds`, the skills with items left over get a second round with the leftovers.
 *     Never more than `maxRounds`, and rounds stop being added once the estimated time passes `budgetSeconds`.
 *  3. Game: items that are still weak (mean strength under 0.5) go to the sober LEARN game of their skill
 *     (no clock, no punishment); items that are fairly strong go to the ARCADE (pressure keeps them sharp).
 *  4. Exercise: the generators cannot target items, so for each round every (level, seed) the player may play is
 *     generated (levels 1..cap, seeds 1..SEEDS) and the one containing the most of the chosen itemIds wins
 *     (ties: lower level, then lower seed). The scene then launches that level with that seed.
 */
import { generate } from '../exercises';
import { GAMES } from '../game/registry';
import { currentStrength, DAY_MS, pickForReview, type Mastery } from '../progress';
import type { InstrumentId } from '../model/instrument';
import type { SkillId } from '../model/exercise';
import type { GameDef } from '../game/types';

export const REVIEW_THRESHOLD = 0.85;
/** Urgency bonus per day since a skill was last seen (capped at `STALE_DAYS_CAP` days): the tie-breaker that rotates the skills. */
export const STALE_BONUS_PER_DAY = 0.15;
export const STALE_DAYS_CAP = 8;
/** How many of the weakest items of a skill count for its urgency. */
const URGENCY_ITEMS = 16;
export const SEEDS = 16;
const ITEMS_PER_ROUND = 8;
/** Estimated seconds a round of each game takes (learn rounds are shorter than arcade runs). */
export const ROUND_SECONDS: Record<string, number> = {
  pulso: 60, salto: 110, fireflies: 60, ninja: 100, telar: 60, portero: 100, forge: 70, wizard: 100, climb: 90, tower: 150, diana: 80, cohete: 120,
  compas: 60, concierto: 100, eco: 90, contrasena: 120, cartografo: 60, codigo: 100,
};

export interface ReviewRound {
  skill: SkillId;
  gameId: string;
  mode: 'learn' | 'practice';
  level: number;
  seed: number;
  /** The weak items this round was built for, and how many of them its exercise really contains. */
  items: string[];
  covered: number;
  /** Mean current strength of `items` when planned. */
  strength: number;
  seconds: number;
}

export interface ReviewPlan {
  rounds: ReviewRound[];
  seconds: number;
  /** Items below the threshold across the open skills (before limits). */
  due: number;
}

export interface ReviewOptions {
  now: number;
  instrument: InstrumentId;
  mastery: Mastery;
  /** Skills the player has open. */
  skills: SkillId[];
  /** Highest level the player may be given per skill (default 2). */
  levelCap?: Partial<Record<SkillId, number>>;
  maxRounds?: number;
  minRounds?: number;
  budgetSeconds?: number;
  /** Module review: a skill that must have a round even when nothing is weak, played at `level` with the learn game. With `minRounds`, the rounds that are missing are filled with practice of it and the earlier skills. */
  must?: { skill: SkillId; level: number };
  /** Learn at or under this mean strength, arcade above it. */
  learnBelow?: number;
}

const gameOf = (skill: SkillId, mode: 'learn' | 'practice'): GameDef | undefined => Object.values(GAMES).find((g) => g.skill === skill && g.mode === mode && g.scene);

/**
 * ItemIds an older version of a generator wrote and that no exercise produces any more (techniques with frets,
 * "techniques:hammer:s3:f4>f7"). They stay in the saved mastery as orphans; the review and the due count ignore them.
 */
export function isLegacyItemId(id: string): boolean {
  return /^techniques:.*:f\d/.test(id) || /^techniques:(hammer|pull):/.test(id);
}

/** Weak items of a skill, weakest first, without orphans. */
function weakItems(mastery: Mastery, now: number, skill: SkillId, threshold: number): string[] {
  return pickForReview(mastery, now, 1000, { prefix: `${skill}:`, threshold }).filter((id) => !isLegacyItemId(id));
}

/** Days since any item of the skill was last seen (0 when it never was: nothing to be stale about). */
function daysSinceSeen(mastery: Mastery, now: number, skill: SkillId): number {
  let last = -Infinity;
  for (const [id, it] of Object.entries(mastery.items)) if (id.startsWith(`${skill}:`) && !isLegacyItemId(id) && it.lastSeen > last) last = it.lastSeen;
  return last === -Infinity ? 0 : Math.max(0, now - last) / DAY_MS;
}

/** How much a skill needs a round: the mean weakness of its weakest items plus a bonus for the days it has not been seen. */
export function skillUrgency(mastery: Mastery, now: number, skill: SkillId, items: string[]): number {
  const top = items.slice(0, URGENCY_ITEMS);
  if (!top.length) return 0;
  const mean = top.reduce((s, id) => s + 1 - currentStrength(mastery.items[id], now), 0) / top.length;
  return mean + STALE_BONUS_PER_DAY * Math.min(STALE_DAYS_CAP, daysSinceSeen(mastery, now, skill));
}

export function skillOfItem(id: string): SkillId | null {
  const p = id.split(':')[0];
  return Object.values(GAMES).some((g) => g.skill === p) ? (p as SkillId) : null;
}

/** The (level, seed) up to `cap` whose exercise contains the most of `items`. */
export function bestExercise(skill: SkillId, instrument: InstrumentId, items: string[], cap: number, length: number): { level: number; seed: number; covered: number } {
  const want = new Set(items);
  let best = { level: Math.max(1, Math.min(cap, 1)), seed: 1, covered: -1 };
  for (let level = 1; level <= cap; level++) {
    for (let seed = 1; seed <= SEEDS; seed++) {
      const ex = generate(skill, { instrument, level, seed, length });
      const got = new Set<string>();
      for (const t of ex.targets) if (want.has(t.itemId)) got.add(t.itemId);
      if (got.size > best.covered) best = { level, seed, covered: got.size };
    }
  }
  return best;
}

export function planReview(o: ReviewOptions): ReviewPlan {
  const maxRounds = o.maxRounds ?? 5;
  const minRounds = Math.min(maxRounds, o.minRounds ?? 3);
  const budget = o.budgetSeconds ?? 600;
  const learnBelow = o.learnBelow ?? 0.5;
  const cap = (s: SkillId) => Math.max(1, Math.min(10, o.levelCap?.[s] ?? 2));

  interface Pool { skill: SkillId; items: string[]; urgency: number }
  const pools: Pool[] = [];
  let due = 0;
  for (const skill of o.skills) {
    const all = weakItems(o.mastery, o.now, skill, REVIEW_THRESHOLD);
    due += all.length;
    if (all.length) pools.push({ skill, items: all, urgency: skillUrgency(o.mastery, o.now, skill, all) });
  }
  pools.sort((a, b) => b.urgency - a.urgency || (a.skill < b.skill ? -1 : 1));

  const rounds: ReviewRound[] = [];
  let seconds = 0;
  const add = (skill: SkillId, items: string[], forceLearnLevel?: number, fillerSeed = 1): boolean => {
    const strength = items.length ? items.reduce((s, id) => s + currentStrength(o.mastery.items[id], o.now), 0) / items.length : 0;
    const mode: 'learn' | 'practice' = forceLearnLevel !== undefined || strength < learnBelow ? 'learn' : 'practice';
    const def = gameOf(skill, mode) ?? gameOf(skill, mode === 'learn' ? 'practice' : 'learn');
    if (!def) return false;
    const secs = ROUND_SECONDS[def.id] ?? 90;
    if (rounds.length > 0 && seconds + secs > budget) return false;
    let level = forceLearnLevel ?? 1;
    let seed = fillerSeed;
    let covered = 0;
    if (items.length) ({ level, seed, covered } = bestExercise(skill, o.instrument, items, cap(skill), def.length));
    rounds.push({ skill, gameId: def.id, mode: def.mode, level, seed, items, covered, strength, seconds: secs });
    seconds += secs;
    return true;
  };

  // The module review's own skill goes first even when nothing is weak.
  if (o.must) {
    const own = pools.find((p) => p.skill === o.must!.skill);
    if (own) add(own.skill, own.items.slice(0, ITEMS_PER_ROUND));
    else add(o.must.skill, [], o.must.level);
  }
  const taken = new Map<SkillId, number>();
  if (o.must && rounds.length) taken.set(o.must.skill, rounds[0].items.length);
  for (const p of pools) {
    if (rounds.length >= maxRounds) break;
    if (taken.has(p.skill)) continue;
    if (!add(p.skill, p.items.slice(0, ITEMS_PER_ROUND))) break;
    taken.set(p.skill, Math.min(p.items.length, ITEMS_PER_ROUND));
  }
  // Too few rounds: the skills with items left get another round with them (repeat until `minRounds`).
  for (let pass = 0; pass < 4 && rounds.length < minRounds && rounds.length < maxRounds; pass++) {
    let added = false;
    for (const p of pools) {
      if (rounds.length >= minRounds || rounds.length >= maxRounds) break;
      const used = taken.get(p.skill) ?? 0;
      const left = p.items.slice(used, used + ITEMS_PER_ROUND);
      if (left.length === 0) continue;
      if (add(p.skill, left)) {
        taken.set(p.skill, used + left.length);
        added = true;
      }
    }
    if (!added) break;
  }
  // A module review promises `minRounds` rounds ("Mezcla 2 rondas de este módulo y los anteriores"): when too few skills have weak items,
  // the missing rounds are plain practice of the module's own skill and the earlier ones (sober game, a different level and seed each).
  if (o.must) {
    const order = [o.must.skill, ...o.skills.filter((s) => s !== o.must!.skill).reverse()];
    for (let k = rounds.length; rounds.length < minRounds && k < minRounds * 3; k++) {
      const skill = order[k % order.length];
      const level = skill === o.must.skill ? Math.max(1, o.must.level - Math.floor(k / order.length)) : cap(skill);
      if (!add(skill, [], level, 2 + k)) break;
    }
  }
  return { rounds, seconds, due };
}

export interface ReviewSummary {
  items: number;
  improved: number;
  meanBefore: number;
  meanAfter: number;
  bySkill: { skill: string; before: number; after: number }[];
}

/** What a finished review changed: the same items before and after, at the same moment. */
export function summarizeReview(before: Mastery, after: Mastery, items: string[], now: number): ReviewSummary {
  const ids = [...new Set(items)];
  const per = ids.map((id) => ({ id, b: currentStrength(before.items[id], now), a: currentStrength(after.items[id], now) }));
  const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
  const skills = [...new Set(ids.map((i) => i.split(':')[0]))];
  return {
    items: ids.length,
    improved: per.filter((p) => p.a > p.b + 0.01).length,
    meanBefore: mean(per.map((p) => p.b)),
    meanAfter: mean(per.map((p) => p.a)),
    bySkill: skills.map((s) => ({ skill: s, before: mean(per.filter((p) => p.id.startsWith(`${s}:`)).map((p) => p.b)), after: mean(per.filter((p) => p.id.startsWith(`${s}:`)).map((p) => p.a)) })),
  };
}

/**
 * Skills with items that are due, for the hub's blinking cabinets: `count` weak items per skill. An item seen less than a day ago does not count:
 * it was just practised and the first stability is half a day, so a whole session of new things would show ~200 "due" the same evening.
 */
export function dueBySkill(mastery: Mastery, now: number, skills: SkillId[]): Partial<Record<SkillId, number>> {
  const out: Partial<Record<SkillId, number>> = {};
  for (const s of skills) {
    const n = weakItems(mastery, now, s, DUE_THRESHOLD).filter((id) => now - (mastery.items[id]?.lastSeen ?? -Infinity) >= DUE_MIN_AGE_MS).length;
    if (n > 0) out[s] = n;
  }
  return out;
}

/** An item blinks the hub when its current strength falls under this (it was known once and is fading). */
export const DUE_THRESHOLD = 0.5;
/** ... and it was last seen at least this long ago. */
export const DUE_MIN_AGE_MS = DAY_MS;

const sameLocalDay = (a: number, b: number): boolean => {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
};

export interface DailyStatus {
  /** Items due (see `dueBySkill`) across the open skills. */
  due: number;
  /** The daily review was finished today (`course.review.lastAt`). */
  doneToday: boolean;
  /** Something is due and today's review is not done: "Siguiente paso" offers it first. */
  pending: boolean;
}

export function dailyStatus(mastery: Mastery, now: number, skills: SkillId[], lastAt: number | undefined): DailyStatus {
  const due = Object.values(dueBySkill(mastery, now, skills)).reduce((s, n) => s + (n ?? 0), 0);
  const doneToday = lastAt !== undefined && sameLocalDay(lastAt, now);
  return { due, doneToday, pending: due > 0 && !doneToday };
}
