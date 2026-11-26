import { describe, expect, it } from 'vitest';
import { earBpm, earHint, earNotes, earPhrases, earRhythm, earZone, generate, generateEar, levelLabel, MAX_LEVEL } from '../src/exercises';
import { INSTRUMENTS, midiAt, type InstrumentId } from '../src/model/instrument';
import { runRobot } from './helpers/robot';

const INSTS: InstrumentId[] = ['guitar', 'bass4', 'bass5'];
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8];
const levels = Array.from({ length: MAX_LEVEL }, (_, i) => i + 1);
const MAJOR = new Set([0, 2, 4, 5, 7, 9, 11]);
const PENT = new Set([9, 0, 2, 4, 7]); // A minor pentatonic: A C D E G

function phrasesOf(instrument: InstrumentId, level: number, seed: number, length = 24) {
  const ex = generateEar({ instrument, level, seed, length });
  const idx = new Map(earZone(instrument, level).map((z) => [z.midi, z.idx]));
  return { ex, phrases: earPhrases(ex).map((p) => ({ ...p, idx: p.notes.map((n) => idx.get(n.midi)!) })) };
}

describe('ear generator', () => {
  for (const instrument of INSTS) {
    it(`${instrument}: well formed at every level and seed (notes of the zone, unique pitches, a playable position, no repeated note in a row)`, () => {
      const inst = INSTRUMENTS[instrument];
      for (const level of levels)
        for (const seed of SEEDS) {
          const zone = earZone(instrument, level);
          expect(new Set(zone.map((z) => z.midi)).size, `zone L${level}`).toBe(zone.length);
          for (const z of zone) {
            expect(midiAt(inst, z.pos)).toBe(z.midi);
            expect(z.pos.fret).toBeLessThanOrEqual(inst.frets);
          }
          const ex = generate('ear', { instrument, level, seed, length: 16 });
          expect(ex.timed).toBe(false);
          expect(ex.skill).toBe('ear');
          expect(ex.bpm).toBe(earBpm(level, instrument));
          const ph = earPhrases(ex);
          expect(ph.length).toBeGreaterThanOrEqual(1);
          ph.forEach((p, k) => {
            expect(p.notes.length, `phrase length L${level}`).toBe(earNotes(level, instrument));
            expect(ex.targets[p.notes[0].index].phrase).toBe(k);
            for (let i = 1; i < p.notes.length; i++) expect(p.notes[i].midi, `repeat L${level}`).not.toBe(p.notes[i - 1].midi);
          });
          for (const t of ex.targets) {
            expect(t.kind.type).toBe('note');
            if (t.kind.type !== 'note') continue;
            const midi = t.kind.midi;
            expect(zone.some((z) => z.midi === midi)).toBe(true);
            expect(midiAt(inst, t.kind.pos!)).toBe(t.kind.midi);
            expect(t.itemId.startsWith('ear:')).toBe(true);
            expect(t.beat).toBeUndefined();
            expect(t.beats).toBeGreaterThan(0);
          }
        }
    });
  }

  it('each level adds one thing: two notes with the tonic, steps, thirds, leaps, rhythm, two octaves, major, longer, faster', () => {
    for (const instrument of INSTS)
      for (const seed of SEEDS) {
        const diffs = (idx: number[]) => idx.slice(1).map((v, i) => Math.abs(v - idx[i]));
        for (const p of phrasesOf(instrument, 1, seed).phrases) {
          expect(p.idx.length).toBe(2);
          expect(p.idx).toContain(0);
        }
        for (const l of [2, 3]) for (const p of phrasesOf(instrument, l, seed).phrases) expect(diffs(p.idx).every((d) => d === 1), `steps L${l}`).toBe(true);
        for (const p of phrasesOf(instrument, 4, seed).phrases) {
          expect(diffs(p.idx).every((d) => d === 1 || d === 2)).toBe(true);
          expect(diffs(p.idx)).toContain(2);
        }
        for (const l of [5, 6]) for (const p of phrasesOf(instrument, l, seed).phrases) expect(Math.max(...diffs(p.idx)), `leap L${l}`).toBeGreaterThanOrEqual(3);
        for (const l of [1, 2, 3, 4, 5]) for (const t of phrasesOf(instrument, l, seed).ex.targets) expect(t.beats).toBe(1);
        for (const l of [6, 7, 8, 9, 10]) for (const p of phrasesOf(instrument, l, seed).phrases) expect(new Set(p.notes.map((n) => n.beats)).size, `rhythm L${l}`).toBeGreaterThanOrEqual(2);
      }
    expect(levels.map(earRhythm)).toEqual([false, false, false, false, false, true, true, true, true, true]);
    expect(earZone('guitar', 7).length).toBe(11); // two octaves of the pentatonic
    expect(Math.max(...earZone('guitar', 7).map((z) => z.midi)) - Math.min(...earZone('guitar', 7).map((z) => z.midi))).toBe(24);
    expect(earZone('guitar', 6).length).toBe(6);
    expect(earNotes(9, 'guitar')).toBe(6);
    expect(earNotes(8, 'guitar')).toBe(4);
    expect(earBpm(9, 'guitar')).toBe(60);
    expect(earBpm(10, 'guitar')).toBe(96);
  });

  it('scales: the pentatonic of levels 1-7, the C major of 8-10 (every note belongs to it)', () => {
    for (const instrument of INSTS)
      for (const level of levels) {
        const set = level >= 8 ? MAJOR : PENT;
        for (const z of earZone(instrument, level)) expect(set.has(((z.midi % 12) + 12) % 12), `L${level} ${z.midi}`).toBe(true);
      }
  });

  it('the hint fades: zone and first note, then the first note, then nothing', () => {
    expect(levels.map(earHint)).toEqual(['zone', 'zone', 'zone', 'first', 'first', 'none', 'none', 'none', 'none', 'none']);
  });

  it('a bass lives an octave lower, has its own phrase lengths and is played slower', () => {
    for (const level of levels) {
      const g = earZone('guitar', level);
      const b = earZone('bass4', level);
      expect(g.map((z) => z.midi - 12)).toEqual(b.map((z) => z.midi));
      expect(earZone('bass5', level).map((z) => z.midi)).toEqual(b.map((z) => z.midi));
      expect(earBpm(level, 'bass4')).toBeLessThan(earBpm(level, 'guitar'));
      expect(earNotes(level, 'bass4')).toBeLessThanOrEqual(earNotes(level, 'guitar'));
    }
    expect(earNotes(9, 'bass4')).toBe(5);
    expect(earNotes(10, 'bass5')).toBe(5);
    expect(levelLabel('ear', 1, 'bass4')).not.toBe(levelLabel('ear', 1, 'guitar'));
    expect(levels.every((l) => levelLabel('ear', l, 'guitar').length > 0)).toBe(true);
    expect(new Set(levels.map((l) => levelLabel('ear', l, 'guitar'))).size).toBe(10);
  });

  it('notes and phrases can be set (Contraseña asks for one phrase of the length it wants)', () => {
    for (const notes of [2, 3, 5, 8]) {
      const ex = generateEar({ instrument: 'guitar', level: 4, seed: 3, length: 1, notes, phrases: 1 });
      expect(ex.targets).toHaveLength(notes);
      expect(new Set(ex.targets.map((t) => t.phrase))).toEqual(new Set([0]));
    }
    const three = generateEar({ instrument: 'bass4', level: 2, seed: 3, notes: 3, phrases: 3 });
    expect(earPhrases(three)).toHaveLength(3);
    // Level 1 asked for more than two notes is a walk that starts on the tonic.
    const long = generateEar({ instrument: 'guitar', level: 1, seed: 2, notes: 4, phrases: 1 });
    expect(long.targets[0].kind.type === 'note' && long.targets[0].kind.midi).toBe(earZone('guitar', 1)[0].midi);
  });

  it('no phrase repeats the one before it', () => {
    for (const instrument of INSTS)
      for (const level of [2, 3, 4, 5, 6, 7, 8]) {
        const { phrases } = phrasesOf(instrument, level, 5, 40);
        for (let i = 1; i < phrases.length; i++) expect(phrases[i].idx.join()).not.toBe(phrases[i - 1].idx.join());
      }
  });
});

describe('robot repeating phrases with the real detector', () => {
  for (const instrument of INSTS) {
    it(`${instrument}: a perfect robot scores above 95 % at every level`, () => {
      const out: string[] = [];
      for (const level of levels)
        for (const seed of [7, 11, 23]) {
          const ex = generate('ear', { instrument, level, seed, length: 8 });
          const run = runRobot(ex, { seed: 3 });
          out.push(`L${level} s${seed} n=${ex.targets.length} acc=${run.summary.accuracy.toFixed(3)} strays=${run.summary.strays}`);
          expect(run.summary.accuracy, `${instrument} L${level} s${seed}`).toBeGreaterThan(0.95);
        }
      if (process.env.ROBOT_LOG === '1') console.log(`EAR ${instrument}\n  ${out.join('\n  ')}`);
    }, 120000);

    it(`${instrument}: 30 % wrong notes are found one by one (wrong attempts, then the right note resolves them)`, () => {
      const ex = generate('ear', { instrument, level: 3, seed: 4, length: 12 });
      const run = runRobot(ex, { seed: 3, wrongRate: 0.3 });
      expect(run.results.every((r) => r.judgement === 'hit')).toBe(true);
      expect(run.summary.accuracy).toBeLessThan(0.95);
      expect(run.results.reduce((n, r) => n + r.wrongAttempts, 0)).toBeGreaterThanOrEqual(Math.round(0.3 * ex.targets.length) - 1);
    }, 120000);
  }
});
