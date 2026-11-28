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
