/**
 * Fase «Avanzado» (niveles 6-10): cobertura sin huecos, orden y requisitos, recorrido completo siguiendo «Siguiente paso»
 * desde un perfil vacío (básico + avanzado, los tres instrumentos) y repaso con niveles avanzados.
 */
import { describe, expect, it } from 'vitest';
import { ADVANCED_BOSS_LEVELS, ADVANCED_PRACTICE_LEVEL, courseFor } from '../src/course/data';
import { markTuner, readCourse, setManual, writeLevel, writeStep } from '../src/course/blob';
import { deriveCourse, newlyCompleted, newlyUnlocked, reviewLevelCaps, type CourseState } from '../src/course/progress';
import { lockText } from '../src/course/lock';
import { planReview, ROUND_SECONDS } from '../src/course/review';
import { DAY_MS, emptyMastery, updateMastery } from '../src/progress';
import { measureText } from '../src/art/font';
import { generate, MAX_LEVEL } from '../src/exercises';
import { GAMES } from '../src/game/registry';
import { INSTRUMENTS, type InstrumentId } from '../src/model/instrument';
import type { BossStep, Course, CourseModule, PlayStep } from '../src/course/types';

const INSTRUMENT_IDS: InstrumentId[] = ['guitar', 'bass4', 'bass5'];
const NOW = 1_700_000_000_000;

const learnOf = (m: CourseModule) => m.steps.find((s): s is PlayStep => s.kind === 'learn')!;
const practiceOf = (m: CourseModule) => m.steps.find((s): s is PlayStep => s.kind === 'practice')!;
const bossOf = (m: CourseModule) => m.steps.find((s): s is BossStep => s.kind === 'boss')!;
const all = (c: Course) => [...c.modules, ...c.advanced];

describe('Avanzado: datos', () => {
  for (const id of INSTRUMENT_IDS) {
    const course = courseFor(id);

    it(`${id}: cada módulo con habilidad tiene su Avanzado, con el mismo juego, máquina y color`, () => {
      const base = course.modules.filter((m) => m.skill !== null);
      expect(course.advanced.map((m) => m.base)).toEqual(base.map((m) => m.id));
      for (const adv of course.advanced) {
        const b = course.modules.find((m) => m.id === adv.base)!;
        expect(adv.tier).toBe('advanced');
        expect(adv.id).toBe(`${b.id}-adv`);
        expect(adv.skill).toBe(b.skill);
        expect(adv.cabinet).toBe(b.cabinet);
        expect(adv.accent).toBe(b.accent);
        expect(adv.requires).toEqual([]);
        expect(adv.requiresComplete).toContain(b.id);
        expect(adv.steps.map((s) => s.id)).toEqual(['learn', 'practice', 'review', 'boss']);
        expect(learnOf(adv).game).toBe(learnOf(b).game);
        expect(practiceOf(adv).game).toBe(practiceOf(b).game);
        expect(bossOf(adv).phases.map((p) => p.game)).toEqual(bossOf(b).phases.map((p) => p.game));
      }
      expect(new Set(all(course).map((m) => m.id)).size).toBe(all(course).length);
    });

    it(`${id}: aprender + básico cubren sin huecos todo lo que pide la práctica y el jefe del Avanzado (niveles 6-10)`, () => {
      for (const adv of course.advanced) {
        const b = course.modules.find((m) => m.id === adv.base)!;
        const taughtBasic = learnOf(b).goals.map((g) => g.level);
        const taughtAdv = learnOf(adv).goals.map((g) => g.level);
        const basicMax = Math.max(...taughtBasic);
        // The advanced learn step starts right after what the basic one teaches, with no gap and no repeat, and reaches the top.
        expect(taughtAdv, `${adv.id}: aprender avanzado`).toEqual(Array.from({ length: MAX_LEVEL - basicMax }, (_, i) => basicMax + 1 + i));
        const taught = new Set([...taughtBasic, ...taughtAdv]);
        const used = [...practiceOf(adv).goals.map((g) => g.level), ...bossOf(adv).phases.map((p) => p.level)];
        for (const l of used) expect(taught.has(l), `${adv.id} usa el nivel ${l}`).toBe(true);
        expect([...taught].sort((a, c) => a - c), `${adv.id}: 1..10 sin huecos`).toEqual(Array.from({ length: MAX_LEVEL }, (_, i) => i + 1));
        // Everything advanced asks for is above what the basic course asked.
        expect(Math.min(...taughtAdv)).toBeGreaterThan(basicMax);
        expect(practiceOf(adv).goals).toEqual([{ level: ADVANCED_PRACTICE_LEVEL, minStars: 2 }]);
        expect(bossOf(adv).phases.map((p) => p.level)).toEqual(ADVANCED_BOSS_LEVELS);
        expect(new Set(bossOf(adv).phases.map((p) => GAMES[p.game].mode)).size, 'el jefe alterna aprender y practicar').toBe(2);
        // As for the basic one: last level of Aprender asks two stars, the others one.
        expect(learnOf(adv).goals.map((g) => g.minStars)).toEqual(taughtAdv.map((_, i) => (i === taughtAdv.length - 1 ? 2 : 1)));
      }
    });

    it(`${id}: cada nivel del Avanzado se genera para este instrumento con objetivos`, () => {
      for (const adv of course.advanced)
        for (const s of adv.steps) {
          if (s.kind !== 'learn' && s.kind !== 'practice') continue;
          for (const g of s.goals) {
            const def = GAMES[s.game];
            const ex = generate(def.skill, { instrument: id, level: g.level, seed: 3, length: def.length });
            expect(ex.targets.length, `${adv.id} ${s.game} nivel ${g.level}`).toBeGreaterThan(0);
          }
        }
    });

    it(`${id}: orden y requisitos: el Avanzado de X se abre con el jefe de X, y los ids que exige están antes en el orden`, () => {
      const order = all(course).map((m) => m.id);
      for (const adv of course.advanced) {
        for (const r of adv.requiresComplete ?? []) {
          expect(order.indexOf(r), `${adv.id} exige ${r}`).toBeGreaterThanOrEqual(0);
          expect(order.indexOf(r), `${adv.id} exige ${r} antes`).toBeLessThan(order.indexOf(adv.id));
        }
      }
      // Rasgueo II exige Acordes II (cambios entre todos los acordes) además del jefe de Rasgueo.
      expect(course.advanced.find((m) => m.id === 'strumming-adv')!.requiresComplete).toEqual(['strumming', 'chords-adv']);
    });

    it(`${id}: los cambios de acorde de Rasgueo II están enseñados por Acordes (básico + Avanzado)`, () => {
      const chords = course.modules.find((m) => m.id === 'chords')!;
      const chordsAdv = course.advanced.find((m) => m.id === 'chords-adv')!;
      const learnMax = Math.max(...learnOf(chordsAdv).goals.map((g) => g.level), ...learnOf(chords).goals.map((g) => g.level));
      const taught = new Set<string>();
      for (let level = 1; level <= learnMax; level++)
        for (let seed = 1; seed <= 60; seed++)
          for (const t of generate('chords', { instrument: id, level, seed, length: 8 }).targets) {
            const m = /^chords:(.+>.+)$/.exec(t.itemId);
            if (m) taught.add(m[1]);
          }
      const asked = new Set<string>();
      for (let level = 1; level <= MAX_LEVEL; level++)
        for (const length of [4, 8])
          for (let seed = 1; seed <= 60; seed++)
            for (const t of generate('strumming', { instrument: id, level, seed, length }).targets) {
              const m = /^strumming:(.+>.+)$/.exec(t.itemId);
              if (m) asked.add(m[1]);
            }
      expect([...asked].filter((p) => !taught.has(p))).toEqual([]);
    });
  }

  it('la línea de ayuda de cada módulo (título: resumen) cabe en la pantalla del curso sin cortarse (Avanzado)', () => {
    for (const id of INSTRUMENT_IDS)
      for (const m of courseFor(id).advanced) expect(measureText(`${m.title}: ${m.blurb}`), `${id} ${m.id}`).toBeLessThanOrEqual(304);
    // A bass has no barre or power chords: its Acordes II and Rasgueo II say what a bass does.
    const bassChords = courseFor('bass4').advanced.find((m) => m.id === 'chords-adv')!;
    expect(bassChords.blurb).not.toMatch(/potencia/);
    expect(courseFor('guitar').advanced.find((m) => m.id === 'chords-adv')!.blurb).toMatch(/potencia/);
    expect(courseFor('bass5').advanced.find((m) => m.id === 'strumming-adv')!.blurb).toMatch(/bombo/);
  });

  it('el rock y el metal de la guitarra están en el Avanzado de Acordes: Fa con cejilla (8) y acordes de potencia (9), con su jefe', () => {
    const adv = courseFor('guitar').advanced.find((m) => m.id === 'chords-adv')!;
    expect(practiceOf(adv).goals[0].level).toBe(8);
    expect(bossOf(adv).phases.map((p) => p.level)).toEqual([8, 9, 10]);
    const names = (level: number) => new Set(generate('chords', { instrument: 'guitar', level, seed: 1, length: 8 }).targets.map((t) => (t.kind.type === 'chord' ? t.kind.name : '')));
    expect(names(8).has('F')).toBe(true);
    expect([...names(9)].every((n) => /5$/.test(n))).toBe(true);
    expect(learnOf(adv).goals.map((g) => g.level)).toEqual([7, 8, 9, 10]);
  });

  it('el bajo trabaja octavas, quinta y el bombo en Acordes II y Rasgueo II con su propio plan (raíz, quinta y octava)', () => {
    for (const id of ['bass4', 'bass5'] as const) {
      const inst = INSTRUMENTS[id];
      const ex = generate('chords', { instrument: id, level: 8, seed: 2, length: 8 });
      expect(ex.targets.every((t) => t.kind.type === 'note')).toBe(true);
      expect(ex.targets.length).toBeGreaterThanOrEqual(8);
      const strum = generate('strumming', { instrument: id, level: 9, seed: 2, length: 4 });
      expect(strum.targets.every((t) => t.kind.type === 'note')).toBe(true);
      expect(inst.openStrings.length).toBeGreaterThanOrEqual(4);
    }
  });
});

// ---- the whole course, following "Siguiente paso" ----------------------------------------------------------------

interface Trip {
  presses: number;
  basicPresses: number;
  advancedPresses: number;
  seconds: number;
  basicSeconds: number;
  advancedSeconds: number;
  order: string[];
}

/** Plays whatever "Siguiente paso" says with perfect rounds (three stars) until nothing is left. */
function walk(course: Course): { trip: Trip; state: CourseState; blob: unknown } {
  let blob: unknown = {};
  let calibrated = false;
  const trip: Trip = { presses: 0, basicPresses: 0, advancedPresses: 0, seconds: 0, basicSeconds: 0, advancedSeconds: 0, order: [] };
  let state = deriveCourse(course, blob, { calibrated });
  for (let guard = 0; guard < 600 && state.next; guard++) {
    const n = state.next;
    const ms = all(course).find((m) => m.id === n.moduleId)!;
    const step = ms.steps.find((s) => s.id === n.stepId)!;
    let secs = 0;
    if (step.kind === 'tool') {
      if (step.id === 'tuner') blob = markTuner(blob);
      else calibrated = true;
    } else if (step.kind === 'learn' || step.kind === 'practice') {
      blob = writeLevel(blob, step.game, n.level!, 3, NOW);
      secs = ROUND_SECONDS[step.game];
    } else if (step.kind === 'review') {
      blob = writeStep(blob, `${ms.id}:review`, 3, NOW);
      secs = step.rounds * ROUND_SECONDS[learnOf(ms).game];
    } else {
      blob = writeStep(blob, `${ms.id}:boss`, 3, NOW);
      secs = (step as BossStep).phases.reduce((s, p) => s + ROUND_SECONDS[p.game], 0);
    }
    trip.presses++;
    trip.seconds += secs;
    if (ms.tier === 'advanced') {
      trip.advancedPresses++;
      trip.advancedSeconds += secs;
    } else {
      trip.basicPresses++;
      trip.basicSeconds += secs;
    }
    trip.order.push(`${n.moduleId}:${n.stepId}${n.level ? `@${n.level}` : ''}`);
    const next = deriveCourse(course, blob, { calibrated });
    expect(JSON.stringify(next.next), `sin avance tras ${n.moduleId}:${n.stepId}`).not.toBe(JSON.stringify(state.next));
    state = next;
  }
  return { trip, state, blob };
}

describe('recorrido completo siguiendo «Siguiente paso» desde un perfil vacío', () => {
  const report: string[] = [];
  for (const id of INSTRUMENT_IDS) {
    it(`${id}: básico y luego Avanzado, sin bloqueos, hasta que no queda nada (y cada módulo queda completo)`, () => {
      const course = courseFor(id);
      const { trip, state } = walk(course);
      expect(state.next).toBeNull();
      for (const m of [...state.modules, ...state.advanced].filter((x) => x.module.skill !== null)) expect(m.complete, `${m.module.id} completo`).toBe(true);
      // The basic course comes first: no advanced step before the last basic one.
      const firstAdv = trip.order.findIndex((o) => o.includes('-adv:'));
      const lastBasic = Math.max(...trip.order.map((o, i) => (o.includes('-adv:') ? -1 : i)));
      expect(firstAdv).toBeGreaterThan(lastBasic);
      expect(trip.advancedPresses).toBeGreaterThan(0);
      const min = (s: number) => Math.round(s / 60);
      report.push(`${id}: ${trip.presses} pasos (${trip.basicPresses} básico + ${trip.advancedPresses} avanzado), ~${min(trip.seconds)} min (${min(trip.basicSeconds)} + ${min(trip.advancedSeconds)})`);
      // An honest course: a perfect run takes a few hours at most, not days.
      expect(trip.seconds / 60).toBeGreaterThan(60);
      expect(trip.seconds / 60).toBeLessThan(600);
    });
  }

  it('informe', () => {
    // Visible with `npx vitest run tests/advanced.test.ts --reporter=verbose`.
    console.log(report.join('\n'));
    expect(report.length).toBeGreaterThan(0);
  });
});

describe('Avanzado: desbloqueo derivado', () => {
  const guitar = courseFor('guitar');
  const clearBasic = (blob: unknown, id: string) => {
    const m = guitar.modules.find((x) => x.id === id)!;
    let b = blob;
    for (const g of learnOf(m).goals) b = writeLevel(b, learnOf(m).game, g.level, 3, NOW);
    for (const g of practiceOf(m).goals) b = writeLevel(b, practiceOf(m).game, g.level, 3, NOW);
    return writeStep(b, `${id}:boss`, 3, NOW);
  };
  const st = (b: unknown) => deriveCourse(guitar, b, { calibrated: true });

  it('un perfil vacío no abre ningún Avanzado; el jefe de Ritmo abre Ritmo II y no otros', () => {
    expect(st({}).advanced.every((m) => !m.unlocked)).toBe(true);
    const b = clearBasic({}, 'rhythm');
    const s = st(b);
    expect(s.advanced.filter((m) => m.unlocked).map((m) => m.module.id)).toEqual(['rhythm-adv']);
    expect(s.advanced.find((m) => m.module.id === 'rhythm-adv')!.reason).toBe('requires');
    // Practicar de Ritmo sin el jefe no basta.
    const noBoss = writeLevel(writeLevel({}, 'salto', 3, 3, NOW), 'pulso', 5, 3, NOW);
    expect(st(noBoss).advanced.some((m) => m.unlocked)).toBe(false);
  });

  it('Rasgueo II espera a Acordes II además del jefe de Rasgueo', () => {
    let b: unknown = {};
    for (const id of ['rhythm', 'frets', 'strings', 'chords', 'strumming']) b = clearBasic(b, id);
    expect(st(b).advanced.find((m) => m.module.id === 'strumming-adv')!.unlocked).toBe(false);
    expect(lockText(st(b), st(b).advanced.find((m) => m.module.id === 'strumming-adv')!, 'learn')).toMatch(/Acordes II/);
    const m = guitar.advanced.find((x) => x.id === 'chords-adv')!;
    b = writeStep(b, `${m.id}:boss`, 3, NOW);
    expect(st(b).advanced.find((x) => x.module.id === 'strumming-adv')!.unlocked).toBe(true);
  });

  it('el mensaje de bloqueo del Avanzado nombra el jefe que lo abre', () => {
    const s = st({});
    const ms = s.advanced.find((m) => m.module.id === 'chords-adv')!;
    expect(lockText(s, ms, 'learn')).toBe('Bloqueado: supera Acordes · Jefe (EL HERRERO OSCURO).');
  });

  it('abrir a mano un Avanzado y el indicador de desarrollo lo abren; newlyUnlocked y newlyCompleted lo cuentan', () => {
    const manual = setManual({}, 'ear-adv', true);
    expect(st(manual).advanced.find((m) => m.module.id === 'ear-adv')!.reason).toBe('manual');
    expect(deriveCourse(guitar, {}, { calibrated: true, open: true }).advanced.every((m) => m.unlocked)).toBe(true);
    const before = st({});
    const after = st(clearBasic({}, 'rhythm'));
    expect(newlyUnlocked(before, after).map((m) => m.id)).toContain('rhythm-adv');
    const done = st(writeStep(clearBasic({}, 'rhythm'), 'rhythm-adv:boss', 3, NOW));
    expect(newlyCompleted(after, done).map((m) => m.id)).toEqual(['rhythm-adv']);
  });

  it('el repaso y el jefe de un Avanzado se abren con lo que se juega de él, no con haber jugado el básico', () => {
    const b = clearBasic({}, 'rhythm');
    const ms = st(b).advanced.find((m) => m.module.id === 'rhythm-adv')!;
    expect(ms.steps.find((x) => x.id === 'review')!.open).toBe(false);
    expect(ms.steps.find((x) => x.id === 'boss')!.open).toBe(false);
    const played = st(writeLevel(b, 'pulso', 7, 2, NOW)).advanced.find((m) => m.module.id === 'rhythm-adv')!;
    expect(played.steps.find((x) => x.id === 'review')!.open).toBe(true);
  });

  it('los registros viejos no cambian: el blob sin Avanzado se lee igual y no guarda nada nuevo', () => {
    const b = clearBasic({}, 'rhythm');
    expect(Object.keys(readCourse(b).steps)).toEqual(['rhythm:boss']);
  });
});

describe('repaso con niveles avanzados', () => {
  const guitar = courseFor('guitar');
  const open = (b: unknown) => deriveCourse(guitar, b, { calibrated: true, open: true });

  it('con el Avanzado cerrado, el techo del repaso es lo superado; con él abierto, también lo jugado sin estrellas', () => {
    let b: unknown = writeLevel({}, 'pulso', 5, 3, NOW);
    const closed = deriveCourse(guitar, b, { calibrated: true });
    expect(reviewLevelCaps(b, closed, ['rhythm']).rhythm).toBe(5);
    b = writeLevel(b, 'pulso', 8, 0, NOW);
    expect(reviewLevelCaps(b, closed, ['rhythm']).rhythm, 'cerrado: no pasa de lo superado').toBe(5);
    expect(reviewLevelCaps(b, open(b), ['rhythm']).rhythm, 'abierto: llega a lo jugado').toBe(8);
  });

  it('nunca baja de 2 ni pasa de 10, y solo mira las habilidades pedidas', () => {
    const caps = reviewLevelCaps({}, deriveCourse(guitar, {}, { calibrated: true }), ['rhythm', 'frets']);
    expect(caps).toEqual({ rhythm: 2, frets: 2 });
    const b = writeLevel(writeLevel({}, 'tower', 10, 3, NOW), 'ninja', 4, 2, NOW);
    expect(reviewLevelCaps(b, open(b), ['scales']).scales).toBe(10);
  });

  it('el repaso diario usa un nivel avanzado cuando hay elementos flojos de él y el Avanzado está abierto; cerrado no pasa del nivel superado', () => {
    const level = 8;
    const ex = generate('ear', { instrument: 'guitar', level, seed: 4, length: 12 });
    const ids = [...new Set(ex.targets.map((t) => t.itemId))].slice(0, 6);
    let m = emptyMastery();
    for (const id of ids) m = updateMastery(m, [{ itemId: id, judgement: 'miss', delta: 0 }], NOW - 5 * DAY_MS);
    // Played at level 8 (0 stars) with the advanced module open: its items can be reviewed at that level.
    const blob = writeLevel(writeLevel({}, 'eco', 5, 3, NOW), 'eco', level, 0, NOW);
    const st = open(blob);
    const caps = reviewLevelCaps(blob, st, ['ear']);
    const plan = planReview({ now: NOW, instrument: 'guitar', mastery: m, skills: ['ear'], levelCap: caps, maxRounds: 2, minRounds: 1 });
    expect(plan.rounds[0].level).toBeGreaterThanOrEqual(6);
    expect(plan.rounds[0].covered).toBeGreaterThan(0);
    // Closed: the cap is the highest cleared level, so the same weak items find less.
    const closed = deriveCourse(guitar, blob, { calibrated: true });
    expect(reviewLevelCaps(blob, closed, ['ear']).ear).toBe(5);
  });
});
