/**
 * Defectos de la auditoría pedagógica del curso (cada uno se reprodujo con una prueba que fallaba antes del arreglo).
 */
import { describe, expect, it } from 'vitest';
import { courseFor } from '../src/course/data';
import { generate } from '../src/exercises';
import type { InstrumentId } from '../src/model/instrument';
import type { BossStep, PlayStep } from '../src/course/types';

const maxLevelOf = (instrument: InstrumentId, moduleId: string): number => {
  const m = courseFor(instrument).modules.find((x) => x.id === moduleId)!;
  const lvls: number[] = [];
  for (const s of m.steps) {
    if (s.kind === 'practice') s.goals.forEach((g) => lvls.push(g.level));
    if (s.kind === 'boss') (s as BossStep).phases.forEach((p) => lvls.push(p.level));
  }
  return Math.max(...lvls);
};
const learnMax = (instrument: InstrumentId, moduleId: string): number => {
  const m = courseFor(instrument).modules.find((x) => x.id === moduleId)!;
  return Math.max(...(m.steps.find((s) => s.kind === 'learn') as PlayStep).goals.map((g) => g.level));
};

describe('1. Rasgueo no pide cambios de acorde que Acordes no haya enseñado', () => {
  for (const inst of ['guitar', 'bass4', 'bass5'] as InstrumentId[])
    it(`${inst}: los cambios X>Y de Compás y Concierto (práctica y jefe) están en Forja dentro del tramo que enseña Acordes`, () => {
      const taught = new Set<string>();
      for (let level = 1; level <= learnMax(inst, 'chords'); level++)
        for (let seed = 1; seed <= 60; seed++)
          for (const t of generate('chords', { instrument: inst, level, seed, length: 8 }).targets) {
            const m = /^chords:(.+>.+)$/.exec(t.itemId);
            if (m) taught.add(m[1]);
          }
      const asked = new Set<string>();
      for (let level = 1; level <= maxLevelOf(inst, 'strumming'); level++)
        for (let seed = 1; seed <= 60; seed++)
          for (const t of generate('strumming', { instrument: inst, level, seed, length: 8 }).targets) {
            const m = /^strumming:(.+>.+)$/.exec(t.itemId);
            if (m) asked.add(m[1]);
          }
      expect(asked.size).toBeGreaterThan(0);
      const missing = [...asked].filter((p) => !taught.has(p));
      expect(missing, `cambios pedidos en Rasgueo y no enseñados en Acordes (aprender 1..${learnMax(inst, 'chords')})`).toEqual([]);
    });
});

describe('6e. Compás nivel 5 (silencios) no genera strumming:syncopation', () => {
  const ids = (level: number, inst: InstrumentId) => {
    const out = new Set<string>();
    for (let seed = 1; seed <= 80; seed++) for (const t of generate('strumming', { instrument: inst, level, seed, length: 8 }).targets) out.add(t.itemId);
    return out;
  };
  for (const inst of ['guitar', 'bass4'] as InstrumentId[]) {
    it(`${inst}: los niveles 5-7 llaman strumming:rests a un golpe a contratiempo tras un silencio, y la síncopa solo sale desde el nivel 8`, () => {
      for (const level of [1, 2, 3, 4, 5, 6, 7]) expect(ids(level, inst).has('strumming:syncopation'), `nivel ${level}`).toBe(false);
      expect(ids(5, inst).has('strumming:rests')).toBe(true);
      expect(ids(8, inst).has('strumming:syncopation')).toBe(true);
    });
  }
});

describe('4. Aprender se aprueba con 2 estrellas en su último nivel', () => {
  for (const inst of ['guitar', 'bass4'] as InstrumentId[])
    it(`${inst}: el último objetivo de cada Aprender pide 2 estrellas y los demás 1`, () => {
      for (const m of courseFor(inst).modules) {
        const learn = m.steps.find((s) => s.kind === 'learn') as PlayStep | undefined;
        if (!learn) continue;
        const last = learn.goals.length - 1;
        learn.goals.forEach((g, i) => expect(g.minStars, `${m.id} nivel ${g.level}`).toBe(i === last ? 2 : 1));
      }
    });
});

// ---- 2. repaso diario ------------------------------------------------------------------------------------------------------

import { generate as gen } from '../src/exercises';
import { GAMES } from '../src/game/registry';
import { DAY_MS, emptyMastery, updateMastery, type Mastery } from '../src/progress';
import { isLegacyItemId, planReview } from '../src/course/review';
import type { SkillId } from '../src/model/exercise';
import { reviewFlow } from '../src/course/flow';

const SKILLS: SkillId[] = ['rhythm', 'frets', 'fretboard', 'strings', 'chords', 'strumming', 'scales', 'techniques', 'ear'];
const T0 = 1_700_000_000_000;

/** A player who has played Aprender 1-5 and the arcade 3 of every skill once, then reviews daily (always perfect). */
function simulateReviews(inst: InstrumentId, days: number) {
  let now = T0;
  let m: Mastery = emptyMastery();
  const play = (skill: SkillId, level: number, seed: number, length: number) => {
    now += 120_000;
    m = updateMastery(m, gen(skill, { instrument: inst, level, seed, length }).targets.map((t) => ({ itemId: t.itemId, judgement: 'hit' as const, delta: 0 })), now);
  };
  let seed = 1;
  for (const skill of SKILLS) {
    const learn = Object.values(GAMES).find((g) => g.skill === skill && g.mode === 'learn')!;
    for (const l of [1, 2, 3, 4, 5]) play(skill, l, seed++, learn.length);
    play(skill, 3, seed++, learn.length);
  }
  const caps = Object.fromEntries(SKILLS.map((s) => [s, 5])) as Record<SkillId, number>;
  const appearances: Record<string, number[]> = Object.fromEntries(SKILLS.map((s) => [s, []]));
  const coverage: Record<string, { items: number; covered: number }> = Object.fromEntries(SKILLS.map((s) => [s, { items: 0, covered: 0 }]));
  for (let day = 1; day <= days; day++) {
    now += DAY_MS;
    const plan = planReview({ now, instrument: inst, mastery: m, skills: SKILLS, levelCap: caps, maxRounds: 5, minRounds: 3, budgetSeconds: 600 });
    for (const r of plan.rounds) {
      appearances[r.skill].push(day);
      coverage[r.skill].items += r.items.length;
      coverage[r.skill].covered += r.covered;
      const def = GAMES[r.gameId];
      play(r.skill, r.level, r.seed, def.length);
    }
  }
  return { appearances, coverage };
}

/** Longest stretch of days (from day 0) without a review of the skill. */
const longestGap = (days: number[], total: number): number => {
  let prev = 0;
  let worst = 0;
  for (const d of [...days, total + 1]) {
    worst = Math.max(worst, d - prev);
    prev = d;
  }
  return worst;
};

describe('2. repaso diario: toda habilidad con elementos flojos sale con regularidad', () => {
  for (const inst of ['guitar', 'bass4'] as InstrumentId[])
    it(`${inst}: en 21 días repasando a diario ninguna habilidad pasa más de 4 días sin ronda`, () => {
      const { appearances } = simulateReviews(inst, 21);
      const gaps = Object.fromEntries(SKILLS.map((s) => [s, longestGap(appearances[s], 21)]));
      for (const s of SKILLS) expect(gaps[s], `${s}: días ${appearances[s].join(',')}`).toBeLessThanOrEqual(4);
    });

  it('los elementos de Técnicas no llevan trastes ni dirección: familia + cuerda (+ bend y suelta), y el viejo formato se ignora en el repaso', () => {
    for (const inst of ['guitar', 'bass4', 'bass5'] as InstrumentId[])
      for (let level = 1; level <= 10; level++)
        for (let seed = 1; seed <= 20; seed++)
          for (const t of gen('techniques', { instrument: inst, level, seed, length: 8 }).targets)
            expect(t.itemId, `${inst} nivel ${level}`).toMatch(/^techniques:(slide:s\d|legato:s\d|bend:s\d:\+\d(:r)?)$/);
    expect(isLegacyItemId('techniques:hammer:s3:f4>f7')).toBe(true);
    expect(isLegacyItemId('techniques:legato:s2:f3-f4-f5')).toBe(true);
    expect(isLegacyItemId('techniques:bend:s2:f7:+1:r')).toBe(true);
    expect(isLegacyItemId('techniques:slide:s3')).toBe(false);
    expect(isLegacyItemId('chords:Em>Am')).toBe(false);
    // an old orphan never takes a slot of the review nor counts as due
    const m = updateMastery(emptyMastery(), [{ itemId: 'techniques:hammer:s3:f4>f7', judgement: 'hit', delta: 0 }], T0);
    const plan = planReview({ now: T0 + 10 * DAY_MS, instrument: 'guitar', mastery: m, skills: ['techniques'], levelCap: { techniques: 5 } });
    expect(plan.due).toBe(0);
    expect(plan.rounds).toHaveLength(0);
  });

  for (const inst of ['guitar', 'bass4'] as InstrumentId[])
    it(`${inst}: los elementos flojos de Técnicas que elige el repaso están dentro del ejercicio de su ronda (más de la mitad)`, () => {
      const { coverage } = simulateReviews(inst, 21);
      const c = coverage.techniques;
      expect(c.items).toBeGreaterThan(0);
      expect(c.covered / c.items).toBeGreaterThan(0.5);
    });

  it('la semilla de cada ronda del repaso llega entera al juego: las fases del flujo la llevan y su ejercicio contiene lo que la ronda dice cubrir', () => {
    let m: Mastery = emptyMastery();
    for (const skill of ['frets', 'techniques', 'chords'] as SkillId[]) {
      const learn = Object.values(GAMES).find((g) => g.skill === skill && g.mode === 'learn')!;
      for (let seed = 1; seed <= 4; seed++) m = updateMastery(m, gen(skill, { instrument: 'guitar', level: seed, seed, length: learn.length }).targets.map((t) => ({ itemId: t.itemId, judgement: 'hit' as const, delta: 0 })), T0);
    }
    const plan = planReview({ now: T0 + 3 * DAY_MS, instrument: 'guitar', mastery: m, skills: ['frets', 'techniques', 'chords'], levelCap: { frets: 4, techniques: 4, chords: 4 } });
    const flow = reviewFlow(plan, 'daily', 'REPASO', 'cyan', T0);
    expect(flow.phases).toHaveLength(plan.rounds.length);
    plan.rounds.forEach((r, i) => {
      expect(flow.phases[i]).toMatchObject({ gameId: r.gameId, level: r.level, seed: r.seed });
      // launchGame generates exactly (skill, instrument, level, seed, def.length) from the phase
      const ex = gen(GAMES[flow.phases[i].gameId].skill, { instrument: 'guitar', level: flow.phases[i].level, seed: flow.phases[i].seed!, length: GAMES[r.gameId].length });
      const have = new Set(ex.targets.map((t) => t.itemId));
      expect(r.items.filter((id) => have.has(id)).length).toBe(r.covered);
    });
  });
});

// ---- 3. bombo del bajo -----------------------------------------------------------------------------------------------------

import { runRobot } from './helpers/robot';
import { ListenGate } from '../src/game/listenGate';
import { echoKick, KICK_MIDI } from '../src/game/strumming/kick';

describe('3. el bombo del bajo no cuenta como nota del jugador (puerta de escucha con eco, sin comerse sus notas)', () => {
  const tally = (results: { judgement: string }[]) => {
    const t: Record<string, number> = {};
    for (const r of results) t[r.judgement] = (t[r.judgement] ?? 0) + 1;
    return t;
  };
  for (const inst of ['bass4', 'bass5'] as InstrumentId[])
    for (const level of [1, 3, 7, 10]) {
      it(`${inst} nivel ${level}: el bombo solo (a todo volumen) da 'wrong' sin filtro y ninguno con él; tocando a la vez que el bombo (al volumen del juego) se acierta más del 95 %`, () => {
        const ex = gen('strumming', { instrument: inst, level, seed: 1, length: 8 });
        const raw = runRobot(ex, { skipRate: 1, kick: 'raw', kickGain: 1 });
        expect(tally(raw.results).wrong ?? 0, 'sin filtro').toBeGreaterThan(0);
        const quiet = runRobot(ex, { skipRate: 1, kick: 'filtered', kickGain: 1 });
        expect(tally(quiet.results).wrong ?? 0, 'solo bombo, con filtro').toBe(0);
        expect(quiet.summary.strays).toBe(0);

        const played = runRobot(ex, { kick: 'filtered' });
        const ok = played.results.filter((r) => r.judgement === 'hit' || r.judgement === 'early' || r.judgement === 'late').length;
        expect(ok / ex.targets.length, `acertadas ${ok}/${ex.targets.length}`).toBeGreaterThan(0.95);
        const free = runRobot(ex, {});
        const okFree = free.results.filter((r) => r.judgement === 'hit' || r.judgement === 'early' || r.judgement === 'late').length;
        expect(ok, 'con bombo no pierde notas respecto a sin bombo').toBeGreaterThanOrEqual(okFree - 1);
      });
    }

  it('el eco solo quita notas con el tono del bombo dentro de su golpe: lo demás pasa, y un tono esperado igual al del bombo nunca se filtra', () => {
    const gate = new ListenGate();
    echoKick(gate, { ...gen('strumming', { instrument: 'bass4', level: 1, seed: 1, length: 1 }), bpm: 60 }, 10, 0.05);
    const note = (time: number, midi: number) => ({ type: 'note' as const, time, emittedAt: time + 0.1, freq: 50, midi, clarity: 0.9 });
    const kept = gate.filter([note(10.06, KICK_MIDI), note(10.06, 35), note(12.07, KICK_MIDI), note(11.0, KICK_MIDI), { type: 'onset', time: 10.06, rms: 0.5 }]);
    expect(kept.map((e) => (e.type === 'note' ? e.midi : 'onset'))).toEqual([35, KICK_MIDI, 'onset']);
    expect(gate.echoed).toBe(2);
    const g2 = new ListenGate();
    const ex2 = gen('strumming', { instrument: 'bass4', level: 1, seed: 1, length: 1 });
    echoKick(g2, { ...ex2, targets: [{ itemId: 'x', beat: 0, kind: { type: 'note', midi: KICK_MIDI } }] }, 0, 0);
    expect(g2.filter([note(0.01, KICK_MIDI)])).toHaveLength(1);
  });
});

// ---- 5. aviso de repaso -----------------------------------------------------------------------------------------------------

import { deriveCourse } from '../src/course/progress';
import { markReviewDone, writeLevel } from '../src/course/blob';
import { dailyStatus, dueBySkill } from '../src/course/review';
import { writeMastery } from '../src/game/progressBlob';

describe('5. aviso del repaso: sin cifra enorme tras una sesión y con el repaso de hoy como primer paso', () => {
  /** A whole first session: Aprender 1-5 and the arcade of every skill, a couple of minutes per round. */
  const session = (): { mastery: Mastery; end: number } => {
    let now = T0;
    let m: Mastery = emptyMastery();
    let seed = 1;
    for (const skill of SKILLS) {
      const learn = Object.values(GAMES).find((g) => g.skill === skill && g.mode === 'learn')!;
      for (const l of [1, 2, 3, 4, 5]) {
        now += 120_000;
        m = updateMastery(m, gen(skill, { instrument: 'guitar', level: l, seed: seed++, length: learn.length }).targets.map((t) => ({ itemId: t.itemId, judgement: 'hit' as const, delta: 0 })), now);
      }
    }
    return { mastery: m, end: now };
  };

  it('tras una sesión larga no se cuenta lo visto hace menos de un día; al día siguiente sí, sin pasarse', () => {
    const { mastery, end } = session();
    const evening = Object.values(dueBySkill(mastery, end + 30 * 60_000, SKILLS)).reduce((s, n) => s + (n ?? 0), 0);
    expect(evening, 'la misma tarde').toBe(0);
    const tomorrow = dailyStatus(mastery, end + DAY_MS + 3_600_000, SKILLS, undefined);
    expect(tomorrow.due).toBeGreaterThan(0);
    expect(tomorrow.pending).toBe(true);
    expect(dailyStatus(mastery, end + 30 * 60_000, SKILLS, undefined).pending).toBe(false);
  });

  it('course.review.lastAt: con el repaso de hoy hecho ya no está pendiente; mañana vuelve a estarlo', () => {
    const { mastery, end } = session();
    const day2 = end + DAY_MS + 3_600_000;
    expect(dailyStatus(mastery, day2, SKILLS, end).pending).toBe(true);
    expect(dailyStatus(mastery, day2, SKILLS, day2 - 600_000)).toMatchObject({ doneToday: true, pending: false });
    expect(dailyStatus(mastery, day2 + DAY_MS, SKILLS, day2 - 600_000).pending).toBe(true);
  });

  it('deriveCourse ofrece el repaso de hoy (state.daily) solo si se le da la hora; sin ella el curso es el de siempre', () => {
    const { mastery, end } = session();
    let blob: unknown = writeMastery({ course: { tuner: true } }, mastery);
    for (const [g, l] of [['pulso', 1], ['pulso', 2], ['pulso', 3]] as const) blob = writeLevel(blob, g, l, 2, end);
    const day2 = end + DAY_MS + 3_600_000;
    const ctx = { calibrated: false };
    expect(deriveCourse(courseFor('guitar'), blob, ctx).daily.pending).toBe(false);
    const withNow = deriveCourse(courseFor('guitar'), blob, { ...ctx, now: day2 });
    expect(withNow.daily.pending).toBe(true);
    expect(withNow.next).toEqual(deriveCourse(courseFor('guitar'), blob, ctx).next);
    const done = deriveCourse(courseFor('guitar'), markReviewDone(blob, day2 - 1000), { ...ctx, now: day2 });
    expect(done.daily).toMatchObject({ doneToday: true, pending: false });
  });
});

// ---- 6. menores -----------------------------------------------------------------------------------------------------------------

import { BASS_COURSE, GUITAR_COURSE } from '../src/course/data';
import { lockText } from '../src/course/lock';
import { PRACTICE_FAILS } from '../src/course/progress';
import { readLevels, writeStep } from '../src/course/blob';

const ctx0 = { calibrated: false };
const play = (blob: unknown, game: string, level: number, stars: number, at: number) => writeLevel(blob, game, level, stars, at);

describe('6a. Practicar que falla varias veces seguidas no se repite sin fin', () => {
  const base = (): unknown => {
    let b: unknown = { course: { tuner: true } };
    for (let l = 1; l <= 5; l++) b = play(b, 'pulso', l, 2, 1000 + l);
    return b;
  };
  it('cuenta las partidas seguidas por debajo de dos estrellas y las pone a cero al pasar', () => {
    let b = base();
    for (let i = 0; i < 2; i++) b = play(b, 'salto', 3, 1, 2000 + i);
    expect(readLevels(b)['salto:3'].fails).toBe(2);
    b = play(b, 'salto', 3, 2, 3000);
    expect(readLevels(b)['salto:3'].fails).toBeUndefined();
    expect(readLevels(b)['salto:3'].stars).toBe(2);
  });
  it(`tras ${PRACTICE_FAILS} fallos seguidos "Siguiente paso" manda a Repasar, luego al último nivel de Aprender y vuelve a Practicar al jugarlo`, () => {
    let b = base();
    const nextOf = (blob: unknown) => deriveCourse(GUITAR_COURSE, blob, ctx0).next;
    expect(nextOf(b)).toMatchObject({ moduleId: 'rhythm', stepId: 'practice' });
    for (let i = 0; i < PRACTICE_FAILS - 1; i++) b = play(b, 'salto', 3, 1, 2000 + i);
    expect(nextOf(b), 'dos fallos: sigue pidiendo Practicar').toMatchObject({ moduleId: 'rhythm', stepId: 'practice' });
    b = play(b, 'salto', 3, 1, 2100);
    expect(nextOf(b), 'tres fallos: Repasar').toMatchObject({ moduleId: 'rhythm', stepId: 'review', remedy: true });
    b = writeStep(b, 'rhythm:review', 1, 2200);
    expect(nextOf(b), 'repasado sin llegar a dos estrellas: Aprender, su último nivel').toMatchObject({ moduleId: 'rhythm', stepId: 'learn', level: 5, game: 'pulso', remedy: true });
    b = play(b, 'pulso', 5, 2, 2300);
    expect(nextOf(b), 'tras reforzar vuelve a Practicar').toMatchObject({ moduleId: 'rhythm', stepId: 'practice' });
    b = play(b, 'salto', 3, 2, 2400);
    expect(nextOf(b)?.stepId).not.toBe('practice');
  });
});

describe('6b. el jefe se abre con Aprender completo además de Practicar', () => {
  it('con la práctica hecha pero Aprender a medias el jefe sigue cerrado', () => {
    let b: unknown = { course: { tuner: true } };
    b = play(b, 'salto', 3, 2, 1000); // the arcade at level 3 also credits Aprender 1-3
    const s = deriveCourse(GUITAR_COURSE, b, ctx0).modules.find((m) => m.module.id === 'rhythm')!;
    expect(s.practiceDone).toBe(true);
    expect(s.learnDone).toBe(false);
    expect(s.steps.find((x) => x.id === 'boss')!.open).toBe(false);
    b = play(b, 'pulso', 4, 1, 1100);
    b = play(b, 'pulso', 5, 2, 1200);
    const s2 = deriveCourse(GUITAR_COURSE, b, ctx0).modules.find((m) => m.module.id === 'rhythm')!;
    expect(s2.learnDone).toBe(true);
    expect(s2.steps.find((x) => x.id === 'boss')!.open).toBe(true);
  });
});

describe('6c. el mensaje de bloqueo nombra el módulo y el paso que lo abre', () => {
  it('Acordes de guitarra pide Cuerdas · Practicar con el juego, el nivel y las estrellas; el bajo, Escalas', () => {
    const g = deriveCourse(GUITAR_COURSE, {}, ctx0);
    expect(lockText(g, g.modules.find((m) => m.module.id === 'chords')!, 'learn')).toBe('Bloqueado: supera Cuerdas · Practicar (Portero nivel 3, 2 estrellas).');
    const b = deriveCourse(BASS_COURSE, {}, ctx0);
    expect(lockText(b, b.modules.find((m) => m.module.id === 'chords')!, 'learn')).toBe('Bloqueado: supera Escalas · Practicar (Torre nivel 3, 2 estrellas).');
    expect(lockText(g, g.modules.find((m) => m.module.id === 'rhythm')!, 'review')).toBe('Bloqueado: juega algo de Ritmo primero.');
    expect(lockText(g, g.modules.find((m) => m.module.id === 'rhythm')!, 'boss')).toBe('Bloqueado: supera Ritmo · Aprender y Practicar.');
    expect(lockText(g, g.modules.find((m) => m.module.id === 'rhythm')!, 'learn')).toBeNull();
  });
});

describe('6d. el repaso de módulo cumple el número de rondas que anuncia', () => {
  it('con un solo juego jugado y nada flojo repartido igual hace las rondas anunciadas (antes una sola)', () => {
    for (const rounds of [2, 3]) {
      const m = updateMastery(emptyMastery(), gen('rhythm', { instrument: 'guitar', level: 1, seed: 1, length: 8 }).targets.map((t) => ({ itemId: t.itemId, judgement: 'hit' as const, delta: 0 })), T0);
      const plan = planReview({ now: T0 + 1000, instrument: 'guitar', mastery: m, skills: ['rhythm'], levelCap: { rhythm: 3 }, maxRounds: rounds, minRounds: rounds, budgetSeconds: 400, must: { skill: 'rhythm', level: 5 } });
      expect(plan.rounds.length).toBe(rounds);
      expect(new Set(plan.rounds.map((r) => `${r.gameId}@${r.level}#${r.seed}`)).size, 'rondas distintas').toBe(rounds);
    }
    const two = planReview({ now: T0, instrument: 'bass4', mastery: emptyMastery(), skills: ['rhythm', 'frets'], levelCap: {}, maxRounds: 2, minRounds: 2, budgetSeconds: 400, must: { skill: 'frets', level: 5 } });
    expect(two.rounds.map((r) => r.skill)).toEqual(['frets', 'rhythm']);
  });
});
