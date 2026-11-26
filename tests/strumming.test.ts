import { describe, expect, it } from 'vitest';
import { generate, levelLabel, MAX_LEVEL } from '../src/exercises';
import { PAIRS } from '../src/exercises/chords';
import { CHORD_CLEARANCE } from '../src/exercises/strumming';
import { barsOf, kickBeats, segmentsOf, strokesOf } from '../src/game/strumming/pattern';
import type { Exercise } from '../src/model/exercise';
import { INSTRUMENTS, type InstrumentId } from '../src/model/instrument';
import { minTargetGap } from '../src/scoring/judge';

const INSTS: InstrumentId[] = ['guitar', 'bass4', 'bass5'];
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const levels = Array.from({ length: MAX_LEVEL }, (_, i) => i + 1);
const gen = (instrument: InstrumentId, level: number, seed: number, length?: number): Exercise => generate('strumming', { instrument, level, seed, length });
const names = (ex: Exercise) => segmentsOf(ex).map((s) => s.name);

/** The bar patterns (offsets, without a stroke added at beat 2 for a mid-bar change) used by a level over several seeds. */
function cells(instrument: InstrumentId, level: number): Set<string> {
  const set = new Set<string>();
  for (const seed of SEEDS) {
    const bars = new Map<number, number[]>();
    for (const s of strokesOf(gen(instrument, level, seed))) bars.set(s.bar, [...(bars.get(s.bar) ?? []), s.offset]);
    for (const o of bars.values()) set.add(o.filter((x) => x !== 2).join(','));
  }
  return set;
}

describe('strumming generator', () => {
  for (const instrument of INSTS) {
    it(`${instrument}: deterministic, timed, well formed and the first stroke is on beat 0`, () => {
      for (const seed of SEEDS)
        for (const level of levels) {
          const a = gen(instrument, level, seed);
          expect(JSON.stringify(a)).toBe(JSON.stringify(gen(instrument, level, seed)));
          expect(a.skill).toBe('strumming');
          expect(a.timed).toBe(true);
          expect(a.targets[0].beat).toBe(0);
          expect(barsOf(a)).toBe(8);
          let prev = -1;
          for (const t of a.targets) {
            expect(t.itemId.startsWith('strumming:')).toBe(true);
            expect(t.beat!).toBeGreaterThan(prev);
            prev = t.beat!;
          }
        }
    });

    it(`${instrument}: tempo changes by tiers of three levels and the tier starts bring no new rhythm cell`, () => {
      expect(levels.map((l) => gen(instrument, l, 3).bpm)).toEqual([60, 60, 60, 66, 66, 66, 72, 72, 72, 78]);
      // Level 4 recombines quarters and eighths; 7 and 10 only use cells seen before them.
      const quartersAndEighths = new Set([...cells(instrument, 1), ...cells(instrument, 3)]);
      for (const c of cells(instrument, 4)) for (const o of c.split(',').map(Number)) expect(Number.isInteger(o * 2), `L4 offset ${o}`).toBe(true);
      expect(quartersAndEighths.size).toBeGreaterThan(1);
      for (const l of [7, 10]) {
        const before = new Set<string>();
        for (let k = 1; k < l; k++) cells(instrument, k).forEach((c) => before.add(c));
        for (const c of cells(instrument, l)) expect(before.has(c), `L${l} cell ${c}`).toBe(true);
      }
    });

    it(`${instrument}: every level differs from the previous and different seeds differ`, () => {
      for (const seed of SEEDS) {
        let prev = '';
        for (const level of levels) {
          const s = JSON.stringify(gen(instrument, level, seed).targets) + gen(instrument, level, seed).bpm;
          expect(s, `L${level} s${seed}`).not.toBe(prev);
          prev = s;
        }
      }
      expect(new Set(SEEDS.map((s) => JSON.stringify(gen(instrument, 7, s).targets))).size).toBeGreaterThan(1);
    });

    it(`${instrument}: half a beat of clearance after a chord stroke; the quickest gap is a sixteenth only from level 9`, () => {
      for (const seed of SEEDS)
        for (const level of levels) {
          const ex = gen(instrument, level, seed);
          const firsts = new Set(segmentsOf(ex).map((s) => ex.targets[s.first].beat));
          ex.targets.forEach((t, i) => {
            if (!firsts.has(t.beat!) || i + 1 >= ex.targets.length) return;
            expect(ex.targets[i + 1].beat! - t.beat!, `L${level} s${seed} beat ${t.beat}`).toBeGreaterThanOrEqual(CHORD_CLEARANCE);
          });
          const gapBeats = (minTargetGap(ex) * (ex.bpm ?? 60)) / 60;
          if (level === 10) expect(gapBeats).toBeLessThanOrEqual(0.5 + 1e-9);
          else expect(gapBeats, `L${level} s${seed}`).toBeCloseTo(level >= 9 ? 0.25 : level >= 3 ? 0.5 : 1, 5);
        }
    });
  }

  it('guitar: a chord target starts every chord and attacks follow; bass: notes of the closed shape, never the same pitch twice', () => {
    for (const seed of SEEDS)
      for (const level of levels) {
        const g = gen('guitar', level, seed);
        const kinds = new Set(g.targets.map((t) => t.kind.type));
        expect([...kinds].every((k) => k === 'chord' || k === 'attack')).toBe(true);
        expect(segmentsOf(g).every((s) => g.targets[s.first].kind.type === 'chord')).toBe(true);
        for (const id of ['bass4', 'bass5'] as const) {
          const b = gen(id, level, seed);
          const inst = INSTRUMENTS[id];
          expect(b.targets.every((t) => t.kind.type === 'note')).toBe(true);
          for (const t of b.targets) if (t.kind.type === 'note') expect(t.kind.pos!.string).toBeLessThan(inst.openStrings.length);
          for (let i = 1; i < b.targets.length; i++) {
            const a = b.targets[i - 1].kind;
            const c = b.targets[i].kind;
            if (a.type === 'note' && c.type === 'note') expect(c.midi, `${id} L${level} s${seed} #${i}`).not.toBe(a.midi);
          }
        }
      }
  });

  it('chords: only the ones already taught, and the changes of levels 4-6 come from the easy pairs', () => {
    const allowed = (level: number) => (level === 1 ? ['Em'] : level <= 3 ? ['Em', 'Am'] : level <= 6 ? ['Em', 'Am', 'E', 'A'] : ['Em', 'Am', 'E', 'A', 'D', 'G', 'C']);
    for (const seed of SEEDS)
      for (const level of levels) {
        expect(names(gen('guitar', level, seed)).every((n) => allowed(level).includes(n)), `L${level}`).toBe(true);
        if (level >= 4 && level <= 6) {
          const pair = [...new Set(names(gen('guitar', level, seed)))].sort().join();
          expect(PAIRS.slice(0, 3).some((p) => [...p].sort().join() === pair)).toBe(true);
        }
      }
    const bassAllowed = (level: number) => (level === 1 ? ['E'] : level <= 3 ? ['E', 'A'] : level <= 6 ? ['E', 'A', 'D'] : ['E', 'A', 'D', 'G', 'C']);
    for (const seed of SEEDS) for (const level of levels) expect(names(gen('bass4', level, seed)).every((n) => bassAllowed(level).includes(n)), `bass L${level}`).toBe(true);
  });

  it('level 6 changes the chord in the middle of every bar; level 10 loops a four-chord progression', () => {
    for (const seed of SEEDS) {
      const ex = gen('guitar', 6, seed);
      const segs = segmentsOf(ex);
      expect(segs.length).toBe(16);
      segs.forEach((s, i) => expect(ex.targets[s.first].beat! % 4 === 0 || ex.targets[s.first].beat! % 4 >= 2, `segment ${i}`).toBe(true));
      for (const g of segs.slice(1)) expect(g.from).not.toBe(g.name);
      const ten = names(gen('guitar', 10, seed));
      expect(new Set(ten).size).toBeGreaterThanOrEqual(3);
      expect(ten.length).toBe(8);
      expect(ten.slice(4, 8)).toEqual(ten.slice(0, 4));
    }
  });

  it('arrows alternate over the finest subdivision of the bar; the kick falls on beats 1 and 3', () => {
    expect(strokesOf(gen('guitar', 1, 1)).every((s) => s.dir === 'down')).toBe(true);
    for (const s of strokesOf(gen('guitar', 3, 1))) expect(s.dir).toBe(Number.isInteger(s.offset) ? 'down' : 'up');
    for (const s of strokesOf(gen('guitar', 4, 1)).filter((x) => x.offset === 1.5)) expect(s.dir).toBe('up');
    for (const s of strokesOf(gen('guitar', 9, 1)).filter((x) => x.offset % 1 === 0.25)) expect(s.dir).toBe('up');
    expect(kickBeats(gen('bass4', 2, 1))).toEqual(Array.from({ length: 16 }, (_, i) => (i >> 1) * 4 + (i % 2) * 2));
  });

  it('has labels for every level, with its own bass wording', () => {
    for (const l of levels) {
      expect(levelLabel('strumming', l, 'guitar').length).toBeGreaterThan(3);
      expect(levelLabel('strumming', l, 'bass4').length).toBeGreaterThan(3);
    }
    expect(levelLabel('strumming', 1, 'bass4')).not.toBe(levelLabel('strumming', 1, 'guitar'));
  });
});
