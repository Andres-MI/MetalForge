import { describe, expect, it } from 'vitest';
import type { DetectorEvent } from '../src/detection/detector';
import { generate, levelLabel, techniqueName } from '../src/exercises';
import type { Exercise, Target, TechniqueKind } from '../src/model/exercise';
import { INSTRUMENTS, type InstrumentId } from '../src/model/instrument';
import { Judge } from '../src/scoring/judge';
import { fakePluck } from '../src/game/input';
import { runRobot } from './helpers/robot';

const INSTRUMENT_IDS: InstrumentId[] = ['guitar', 'bass4', 'bass5'];

function techniqueOf(ex: Exercise, i: number): TechniqueKind {
  const k = ex.targets[i].kind;
  if (k.type !== 'technique') throw new Error('not a technique');
  return k;
}

describe('techniques generator', () => {
  for (const instrument of INSTRUMENT_IDS) {
    it(`${instrument}: ten levels, deterministic, stable item ids, notes inside the instrument`, () => {
      const inst = INSTRUMENTS[instrument];
      const lo = Math.min(...inst.openStrings);
      const hi = Math.max(...inst.openStrings) + inst.frets;
      for (let level = 1; level <= 10; level++) {
        const a = generate('techniques', { instrument, level, seed: 5 });
        const b = generate('techniques', { instrument, level, seed: 5 });
        expect(b).toEqual(a);
        expect(a.skill).toBe('techniques');
        expect(a.targets.length).toBe(8);
        expect(levelLabel('techniques', level, instrument)).not.toBe('');
        a.targets.forEach((t, i) => {
          const k = techniqueOf(a, i);
          expect(t.itemId.startsWith('techniques:')).toBe(true);
          for (const m of k.path) {
            expect(m).toBeGreaterThanOrEqual(lo);
            expect(m).toBeLessThanOrEqual(hi);
          }
          if (i > 0) expect(t.itemId).not.toBe(a.targets[i - 1].itemId);
          expect(techniqueName(k)).not.toBe('');
        });
      }
      expect(generate('techniques', { instrument, level: 3, seed: 1 })).not.toEqual(generate('techniques', { instrument, level: 3, seed: 2 }));
    });
  }

  it('each level adds one technique (guitar)', () => {
    const names = (level: number) => {
      const ex = generate('techniques', { instrument: 'guitar', level, seed: 9, length: 24 });
      return new Set(ex.targets.map((_, i) => techniqueOf(ex, i).technique));
    };
    expect([...names(1)]).toEqual(['slide']);
    expect([...names(2)]).toEqual(['slide']);
    expect([...names(3)]).toEqual(['hammer']);
    expect([...names(4)]).toEqual(['pull']);
    expect([...names(5)]).toEqual(['legato']);
    expect([...names(6)]).toEqual(['bend']);
    expect([...names(9)].sort()).toEqual(['bend', 'hammer', 'legato', 'pull', 'slide']);
    // hammer goes up, pull goes down, legato series have 3 or 4 notes
    const h = generate('techniques', { instrument: 'guitar', level: 3, seed: 2, length: 12 });
    h.targets.forEach((_, i) => expect(techniqueOf(h, i).path[1]).toBeGreaterThan(techniqueOf(h, i).path[0]));
    const p = generate('techniques', { instrument: 'guitar', level: 4, seed: 2, length: 12 });
    p.targets.forEach((_, i) => expect(techniqueOf(p, i).path[1]).toBeLessThan(techniqueOf(p, i).path[0]));
    const s = generate('techniques', { instrument: 'guitar', level: 5, seed: 2, length: 12 });
    s.targets.forEach((_, i) => expect([3, 4]).toContain(techniqueOf(s, i).path.length));
  });

  it('slides: level 1 covers two frets, level 2 three to five', () => {
    for (const [level, lo, hi] of [[1, 2, 2], [2, 3, 5]] as const) {
      const ex = generate('techniques', { instrument: 'guitar', level, seed: 4, length: 24 });
      ex.targets.forEach((_, i) => {
        const d = Math.abs(techniqueOf(ex, i).path[1] - techniqueOf(ex, i).path[0]);
        expect(d).toBeGreaterThanOrEqual(lo);
        expect(d).toBeLessThanOrEqual(hi);
      });
    }
  });

  it('bass: no bend of a tone anywhere, long slides instead on level 7', () => {
    for (const instrument of ['bass4', 'bass5'] as const) {
      for (let level = 1; level <= 10; level++) {
        const ex = generate('techniques', { instrument, level, seed: 6, length: 24 });
        ex.targets.forEach((_, i) => {
          const k = techniqueOf(ex, i);
          if (k.technique === 'bend') expect(k.semitones).toBe(1);
        });
      }
      const l7 = generate('techniques', { instrument, level: 7, seed: 6, length: 24 });
      l7.targets.forEach((_, i) => {
        const k = techniqueOf(l7, i);
        expect(k.technique).toBe('slide');
        expect(Math.abs(k.path[1] - k.path[0])).toBeGreaterThanOrEqual(4);
      });
      expect(levelLabel('techniques', 7, instrument)).toContain('Slides');
    }
    const g7 = generate('techniques', { instrument: 'guitar', level: 7, seed: 6, length: 12 });
    g7.targets.forEach((_, i) => expect(techniqueOf(g7, i).semitones).toBe(2));
  });

  it('level 8 bends are released, level 10 is timed with room for the move', () => {
    const l8 = generate('techniques', { instrument: 'guitar', level: 8, seed: 1 });
    l8.targets.forEach((_, i) => expect(techniqueOf(l8, i).release).toBe(true));
    const l10 = generate('techniques', { instrument: 'guitar', level: 10, seed: 1 });
    expect(l10.timed).toBe(true);
    expect(l10.bpm).toBeGreaterThan(0);
    l10.targets.forEach((t: Target, i) => {
      expect(t.beat).toBe(i * 3);
      expect(t.beats).toBeLessThan(3);
    });
    expect(generate('techniques', { instrument: 'guitar', level: 9, seed: 1 }).timed).toBe(false);
  });
});

// ------------------------------------------------------------------------------------------------------------------
// Judge with hand-made events

const legatoEv = (time: number, from: number, to: number): DetectorEvent => ({ type: 'legato', time, emittedAt: time + 0.05, from, to, cents: (to - from) * 100 });
const slideEv = (time: number, from: number, to: number): DetectorEvent => ({ type: 'slide', time, emittedAt: time + 0.15, from, to, cents: (to - from) * 100, duration: 0.2 });
const note = (time: number, midi: number) => fakePluck(time, midi);

function exercise(kinds: TechniqueKind[], timed = false): Exercise {
  return {
    id: 't',
    skill: 'techniques',
    instrument: 'guitar',
    timed,
    ...(timed ? { bpm: 60 } : {}),
    targets: kinds.map((kind, i) => ({ itemId: `techniques:t${i}`, kind, ...(timed ? { beat: i * 3, beats: 2 } : {}) })),
  };
}
const hammer: TechniqueKind = { type: 'technique', technique: 'hammer', path: [50, 52] };
const pull: TechniqueKind = { type: 'technique', technique: 'pull', path: [52, 50] };
const legato: TechniqueKind = { type: 'technique', technique: 'legato', path: [50, 52, 54, 52] };
const slide: TechniqueKind = { type: 'technique', technique: 'slide', path: [50, 54] };
const bend1: TechniqueKind = { type: 'technique', technique: 'bend', path: [60], semitones: 1 };
const bendRel: TechniqueKind = { type: 'technique', technique: 'bend', path: [60], semitones: 1, release: true };

/** Track readings every 10 ms of a pitch curve (cents above `midi`). */
function readings(midi: number, from: number, to: number, curve: (t: number) => number): DetectorEvent[] {
  const out: DetectorEvent[] = [];
  for (let t = from; t < to; t += 0.01) out.push({ type: 'track', time: t, emittedAt: t + 0.02, freq: 440, midi: midi + curve(t - from) / 100, clarity: 0.95, rms: 0.1, span: 0.03 });
  return out;
}

describe('Judge: technique targets (untimed)', () => {
  it('hammer-on: pluck then a legato event with the right notes', () => {
    const j = new Judge(exercise([hammer]));
    j.push([...note(0.2, 50), legatoEv(0.5, 50, 52)]);
    expect(j.done).toBe(true);
    const r = j.results()[0];
    expect(r.judgement).toBe('hit');
    expect(r.wrongAttempts).toBe(0);
    expect(r.technique?.picked).toBe(false);
  });

  it('a legato to the wrong note is a wrong attempt and the player tries again', () => {
    const j = new Judge(exercise([hammer]));
    const wrong = j.push([...note(0.2, 50), legatoEv(0.5, 50, 53)]);
    expect(wrong).toHaveLength(1);
    expect(wrong[0]).toMatchObject({ judgement: 'wrong', final: false });
    expect(wrong[0].technique?.reason).toBe('target');
    j.push([...note(1.2, 50), legatoEv(1.5, 50, 52)]);
    expect(j.done).toBe(true);
    expect(j.results()[0].wrongAttempts).toBe(1);
    expect(j.summary().cleanliness).toBe(0);
  });

  it('plucking the wrong note first is a wrong attempt', () => {
    const j = new Judge(exercise([hammer]));
    const r = j.push(note(0.2, 51));
    expect(r[0]).toMatchObject({ judgement: 'wrong', final: false, heard: [51] });
  });

  it('a second pick instead of the legato is accepted but not clean', () => {
    const j = new Judge(exercise([hammer]));
    j.push([...note(0.2, 50), ...note(0.7, 52)]);
    expect(j.done).toBe(true);
    const r = j.results()[0];
    expect(r.judgement).toBe('hit');
    expect(r.technique?.picked).toBe(true);
    expect(r.wrongAttempts).toBe(1);
    expect(j.summary().cleanliness).toBe(0);
  });

  it('a series needs every step in order; picking some steps still completes it', () => {
    const j = new Judge(exercise([legato]));
    j.push([...note(0.2, 50), legatoEv(0.5, 50, 52), legatoEv(0.8, 52, 54)]);
    expect(j.done).toBe(false);
    j.push([legatoEv(1.1, 54, 52)]);
    expect(j.done).toBe(true);
    expect(j.results()[0].technique).toMatchObject({ steps: 3, step: 3, picked: false });
    const k = new Judge(exercise([legato]));
    k.push([...note(0.2, 50), legatoEv(0.5, 50, 52), ...note(0.8, 54), legatoEv(1.1, 54, 52)]);
    expect(k.done).toBe(true);
    expect(k.results()[0].technique?.picked).toBe(true);
  });

  it('pull-off: a legato event down', () => {
    const j = new Judge(exercise([pull]));
    j.push([...note(0.2, 52), legatoEv(0.5, 52, 50)]);
    expect(j.results()[0].judgement).toBe('hit');
  });

  it('slide: the slide event to the right fret; a jump is a step, not a slide', () => {
    const j = new Judge(exercise([slide]));
    j.push([...note(0.2, 50), slideEv(0.5, 50, 54)]);
    expect(j.done).toBe(true);
    const k = new Judge(exercise([slide]));
    const r = k.push([...note(0.2, 50), legatoEv(0.5, 50, 54)]);
    expect(r[0].technique?.reason).toBe('step');
    expect(k.done).toBe(false);
    const w = new Judge(exercise([slide]));
    const x = w.push([...note(0.2, 50), slideEv(0.5, 50, 55)]);
    expect(x[0]).toMatchObject({ judgement: 'wrong', final: false });
  });

  it('bend: the pitch reaches +1 semitone and holds; half of it does not count', () => {
    const j = new Judge(exercise([bend1]));
    j.push([...note(0.2, 60), ...readings(60, 0.25, 0.4, () => 0), ...readings(60, 0.4, 0.7, (t) => Math.min(100, t * 500))]);
    expect(j.done).toBe(true);
    const r = j.results()[0];
    expect(Math.abs(r.technique!.errorCents!)).toBeLessThan(15);
    expect(r.wrongAttempts).toBe(0);
    const h = new Judge(exercise([bend1]));
    h.push([...note(0.2, 60), ...readings(60, 0.25, 0.4, () => 0), ...readings(60, 0.4, 1.2, () => 50)]);
    expect(h.done).toBe(false);
    expect(h.currentIndex).toBe(0);
  });

  it('a bend that lands 20 cents flat is accepted but not clean', () => {
    const j = new Judge(exercise([bend1]));
    j.push([...note(0.2, 60), ...readings(60, 0.25, 0.4, () => 0), ...readings(60, 0.4, 1.0, () => 80)]);
    expect(j.done).toBe(true);
    expect(j.results()[0].wrongAttempts).toBe(1);
  });

  it('bend and release needs the way back', () => {
    const j = new Judge(exercise([bendRel]));
    j.push([...note(0.2, 60), ...readings(60, 0.25, 0.4, () => 0), ...readings(60, 0.4, 0.9, () => 100)]);
    expect(j.done).toBe(false);
    j.push(readings(60, 0.9, 1.3, () => 0));
    expect(j.done).toBe(true);
  });

  it('skipCurrent gives the target up and the next one waits', () => {
    const j = new Judge(exercise([hammer, pull]));
    j.skipCurrent();
    expect(j.results()[0].judgement).toBe('miss');
    expect(j.currentIndex).toBe(1);
  });
});

describe('Judge: technique targets (timed)', () => {
  it('judges the pluck against the beat and the move afterwards', () => {
    const ex = exercise([hammer, slide], true);
    const j = new Judge(ex, { startTime: 0 });
    j.push([...note(0.01, 50), legatoEv(0.4, 50, 52), ...note(3.02, 50), slideEv(3.4, 50, 54)]);
    j.advance(10);
    expect(j.results().map((r) => r.judgement)).toEqual(['hit', 'hit']);
  });

  it('a pluck on time with no move is wrong; no pluck is a miss', () => {
    const ex = exercise([hammer, hammer], true);
    const j = new Judge(ex, { startTime: 0 });
    j.push(note(0.01, 50));
    j.advance(10);
    const r = j.results();
    expect(r[0].judgement).toBe('wrong');
    expect(r[0].technique?.reason).toBe('timeout');
    expect(r[1].judgement).toBe('miss');
  });

  it('a late pluck is judged late, the move still counts', () => {
    const ex = exercise([hammer], true);
    const j = new Judge(ex, { startTime: 0 });
    j.push([...note(0.15, 50), legatoEv(0.5, 50, 52)]);
    expect(j.results()[0].judgement).toBe('late');
  });

  it('a wrong note in the window of the target is wrong', () => {
    const ex = exercise([hammer], true);
    const j = new Judge(ex, { startTime: 0 });
    j.push(note(0.02, 52));
    expect(j.results()[0].judgement).toBe('wrong');
  });

  it('a pick instead of the legato counts in timed play too', () => {
    const ex = exercise([hammer], true);
    const j = new Judge(ex, { startTime: 0 });
    j.push([...note(0.01, 50), ...note(0.6, 52)]);
    expect(j.results()[0]).toMatchObject({ judgement: 'hit', wrongAttempts: 1 });
    expect(j.results()[0].technique?.picked).toBe(true);
  });
});

// ------------------------------------------------------------------------------------------------------------------
// Robot: synthesised techniques through the real detector and the Judge

describe('robot plays techniques with the real detector', () => {
  for (const instrument of INSTRUMENT_IDS) {
    it(`${instrument}: a perfect player gets three stars on every level`, () => {
      for (let level = 1; level <= 10; level++) {
        const ex = generate('techniques', { instrument, level, seed: 3, length: 4 });
        const run = runRobot(ex);
        expect(run.summary.stars, `level ${level}`).toBe(3);
        expect(run.summary.hits, `level ${level}`).toBe(4);
      }
    }, 60000);
  }

  it('wrong plucks are retried and cost cleanliness (untimed), and wreck a timed round', () => {
    const ex = generate('techniques', { instrument: 'guitar', level: 3, seed: 3, length: 6 });
    const run = runRobot(ex, { wrongRate: 0.5 });
    expect(run.summary.hits).toBe(6);
    expect(run.summary.cleanliness).toBeLessThanOrEqual(0.55);
    expect(run.summary.stars).toBeLessThan(3);
    const timed = runRobot(generate('techniques', { instrument: 'guitar', level: 10, seed: 3, length: 4 }), { wrongRate: 0.5 });
    expect(timed.summary.wrong).toBeGreaterThanOrEqual(1);
    expect(timed.summary.stars).toBeLessThan(3);
  });

  it('legato played with picks is accepted but is never three stars', () => {
    const ex = generate('techniques', { instrument: 'guitar', level: 5, seed: 3, length: 4 });
    const run = runRobot(ex, { pickRate: 1 });
    expect(run.summary.hits).toBe(4);
    expect(run.summary.cleanliness).toBeLessThanOrEqual(0.25);
    expect(run.summary.stars).toBeLessThan(3);
    expect(run.results.every((r) => r.technique?.picked)).toBe(true);
  });

  it('a bend let go half way never completes (untimed it waits, timed it is wrong)', () => {
    const ex = generate('techniques', { instrument: 'guitar', level: 10, seed: 8, length: 6 });
    const bends = ex.targets.filter((t) => t.kind.type === 'technique' && t.kind.technique === 'bend').length;
    const run = runRobot(ex, { underbendRate: 1 });
    expect(run.summary.wrong).toBe(bends);
    expect(run.summary.stars).toBeLessThan(3);
  });

  it('nothing played in a timed round: all misses, no stars', () => {
    const ex = generate('techniques', { instrument: 'bass4', level: 10, seed: 3, length: 4 });
    const run = runRobot(ex, { skipRate: 1 });
    expect(run.summary.miss).toBe(4);
    expect(run.summary.stars).toBe(0);
  });
});
