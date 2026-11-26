import { describe, expect, it } from 'vitest';
import { generate } from '../src/exercises';
import { baseLimit, gatePerformance, limitRange, nextLimit, restartLimit } from '../src/game/cohete/pace';
import {
  CLUMSY_POINTS, CoheteRun, comboMultiplier, FLAWLESS_BONUS, MAX_HEARTS, MAX_RESTARTS, PASS_POINTS, speedFactor, WAVES, WRONG_GRACE,
} from '../src/game/cohete/state';
import { makeFakeControl } from '../src/game/fakePlayer';
import { FakeInput, fakeTechnique } from '../src/game/input';
import { GameSession } from '../src/game/session';
import { failureHint, goalLevels, goalsReached, PitchCurve, plotRange } from '../src/game/techniques/curve';
import type { TechniqueKind } from '../src/model/exercise';
import type { InstrumentId } from '../src/model/instrument';
import { SPRITES } from '../src/art/sprites';

const INSTRUMENT_IDS: InstrumentId[] = ['guitar', 'bass4', 'bass5'];

describe('Cohete pace (pure)', () => {
  it('base limit shrinks with the level, bass gets 20 % more', () => {
    expect(baseLimit(1, 'guitar')).toBe(11);
    expect(baseLimit(9, 'guitar')).toBe(7);
    for (let l = 2; l <= 10; l++) expect(baseLimit(l, 'guitar')).toBeLessThan(baseLimit(l - 1, 'guitar'));
    for (let l = 1; l <= 10; l++) expect(baseLimit(l, 'bass4') / baseLimit(l, 'guitar')).toBeCloseTo(1.2, 1);
  });

  it('performance: clean and instant 1, unclean halves, crash 0', () => {
    expect(gatePerformance(0, 5, true, false)).toBe(1);
    expect(gatePerformance(5, 5, true, false)).toBeCloseTo(0.4);
    expect(gatePerformance(0, 5, false, false)).toBe(0.5);
    expect(gatePerformance(0, 5, true, true)).toBe(0);
  });

  it('the limit follows the play inside the band, a restart gives 25 % more', () => {
    const r = limitRange(10);
    let lim = 10;
    for (let i = 0; i < 40; i++) lim = nextLimit(lim, [1, 1, 1, 1], 10);
    expect(lim).toBe(r.min);
    for (let i = 0; i < 40; i++) lim = nextLimit(lim, [0, 0, 0, 0], 10);
    expect(lim).toBe(r.max);
    expect(restartLimit(10, 10)).toBe(12.5);
  });
});

describe('Cohete rules (pure)', () => {
  it('speed is worth little: a clean slow pass beats an unclean fast one', () => {
    expect(speedFactor(0, 10)).toBe(1.25);
    expect(speedFactor(10, 10)).toBe(1);
    expect([0, 4, 5, 10, 25].map(comboMultiplier)).toEqual([1, 1, 2, 3, 5]);
    const slow = new CoheteRun(2, 'guitar');
    slow.spawn(0, 0);
    const a = slow.pass(slow.limit, true)!;
    const fast = new CoheteRun(2, 'guitar');
    fast.spawn(0, 0);
    const b = fast.pass(0.1, false)!;
    expect(a.points).toBe(PASS_POINTS);
    expect(b.points).toBe(CLUMSY_POINTS);
    expect(a.points).toBeGreaterThan(b.points);
  });

  it('a clean pass grows the combo, an unclean one does not, a wrong attempt halves it (after the grace)', () => {
    const run = new CoheteRun(1, 'guitar');
    for (let i = 0; i < 6; i++) {
      run.spawn(i, i);
      run.pass(i + 1, true);
    }
    expect(run.combo).toBe(6);
    expect(run.multiplier).toBe(2);
    run.spawn(6, 10);
    expect(run.wrong(10 + WRONG_GRACE / 2)).toBe(false);
    expect(run.wrong(10 + WRONG_GRACE + 0.1)).toBe(true);
    expect(run.combo).toBe(3);
    // a gate that had a wrong attempt is not clean even if the Judge says so
    const res = run.pass(12, true)!;
    expect(res.clean).toBe(false);
    expect(run.combo).toBe(3);
  });

  it('time over is a crash: a heart, the combo, and the gate is done; the last heart abandons the stretch', () => {
    const run = new CoheteRun(1, 'guitar');
    run.spawn(0, 0);
    expect(run.expired(run.limit - 0.1)).toBe(false);
    expect(run.expired(run.limit + 0.1)).toBe(true);
    run.combo = 4;
    expect(run.crash()).toBe(false);
    expect(run.hearts).toBe(MAX_HEARTS - 1);
    expect(run.combo).toBe(0);
    expect(run.live).toBeNull();
    run.spawn(1, 20);
    run.crash();
    run.spawn(2, 30);
    expect(run.crash()).toBe(true);
  });

  it('losing every heart restarts the same stretch slower; after the retries the run ends', () => {
    const run = new CoheteRun(3, 'guitar');
    const base = run.limit;
    let limit = base;
    for (let k = 1; k <= MAX_RESTARTS; k++) {
      for (let h = 0; h < MAX_HEARTS; h++) {
        run.spawn(0, 0);
        run.crash();
      }
      const f = run.failWave();
      expect(f.over).toBe(false);
      expect(run.hearts).toBe(MAX_HEARTS);
      expect(f.limit).toBeGreaterThan(k === 1 ? base : limit - 1e-9);
      expect(f.limit).toBeLessThanOrEqual(base * 2);
      limit = f.limit;
      expect(run.restarts).toBe(k);
    }
    expect(run.failWave().over).toBe(true);
    expect(run.over).toBe(true);
  });

  it('a flawless run: bonuses, hearts back at 90 % clean, ends after the last stretch', () => {
    const run = new CoheteRun(2, 'guitar');
    for (let w = 1; w <= WAVES; w++) {
      for (let i = 0; i < 6; i++) {
        run.spawn(i, i);
        run.pass(i + 0.3, true);
      }
      const before = run.score;
      const end = run.completeWave();
      expect(end.bonus).toBe(FLAWLESS_BONUS * w);
      expect(run.score).toBe(before + end.bonus);
      expect(end.over).toBe(w === WAVES);
    }
    expect(run.over).toBe(true);
    expect(run.bestCombo).toBe(18);
  });

  it('the time adapts to harder with clean play', () => {
    const run = new CoheteRun(1, 'guitar');
    const first = run.limit;
    for (let i = 0; i < 6; i++) {
      run.spawn(i, i);
      run.pass(i + 0.2, true);
    }
    expect(run.limit).toBeLessThan(first);
    expect(run.limit).toBeGreaterThanOrEqual(limitRange(first).min);
  });
});

describe('techniques curve (pure)', () => {
  const kind = (technique: TechniqueKind['technique'], path: number[], extra: Partial<TechniqueKind> = {}): TechniqueKind => ({ type: 'technique', technique, path, ...extra });

  it('goal levels of every technique', () => {
    expect(goalLevels(kind('slide', [50, 54]))).toEqual([0, 400]);
    expect(goalLevels(kind('legato', [50, 52, 50, 52]))).toEqual([0, 200, 0, 200]);
    expect(goalLevels(kind('bend', [50], { semitones: 2 }))).toEqual([0, 200]);
    expect(goalLevels(kind('bend', [50], { semitones: 1, release: true }))).toEqual([0, 100, 0]);
    const r = plotRange([0, 200]);
    expect(r.min).toBeLessThan(0);
    expect(r.max).toBeGreaterThan(200);
  });

  it('the curve keeps a window, finds levels in order', () => {
    const c = new PitchCurve(60, 2);
    for (let t = 0; t < 10; t += 0.5) c.add(t, 60);
    expect(c.points[0].time).toBeGreaterThanOrEqual(7.5);
    c.clear();
    const bend = kind('bend', [60], { semitones: 1, release: true });
    for (let i = 0; i < 5; i++) c.add(i * 0.01, 60);
    expect(goalsReached(c, bend)).toBe(1);
    for (let i = 5; i < 10; i++) c.add(i * 0.01, 61);
    expect(goalsReached(c, bend)).toBe(2);
    for (let i = 10; i < 15; i++) c.add(i * 0.01, 60);
    expect(goalsReached(c, bend)).toBe(3);
    // out of order: the top first does not count the start
    const d = new PitchCurve(60);
    for (let i = 0; i < 5; i++) d.add(i * 0.01, 61);
    expect(goalsReached(d, bend)).toBe(0);
    expect(failureHint('step')).toContain('Desliza');
  });
});

describe('fake technique events drive a real session', () => {
  for (const instrument of INSTRUMENT_IDS) {
    it(`${instrument}: untimed levels complete with fake.technique and ask for the pitch track`, () => {
      for (const level of [1, 3, 5, 6, 8]) {
        const ex = generate('techniques', { instrument, level, seed: 4, length: 3 });
        const fake = new FakeInput();
        const session = new GameSession({ exercise: ex, input: fake, metronome: { on: false } });
        const control = makeFakeControl(session, fake);
        session.start();
        expect(fake.tracking).toBe(true);
        for (let i = 0; i < ex.targets.length; i++) {
          const d = control.technique();
          fake.advance(d + 0.4);
        }
        expect(session.finished, `level ${level}`).toBe(true);
        expect(session.summary!.hits, `level ${level}`).toBe(3);
        expect(session.summary!.stars).toBe(3);
        session.dispose();
        expect(fake.tracking).toBe(false);
      }
    });
  }

  it('timed level 10 plays on the beat with fake.play, and a late round is judged late', () => {
    const ex = generate('techniques', { instrument: 'guitar', level: 10, seed: 2, length: 4 });
    const fake = new FakeInput();
    const session = new GameSession({ exercise: ex, input: fake, metronome: { on: false } });
    const control = makeFakeControl(session, fake);
    control.play();
    expect(session.finished).toBe(true);
    expect(session.summary!.hits).toBe(4);
    const fake2 = new FakeInput();
    const late = new GameSession({ exercise: ex, input: fake2, metronome: { on: false } });
    makeFakeControl(late, fake2).play({ offsetMs: 400 });
    expect(late.summary!.late + late.summary!.miss + late.summary!.wrong).toBeGreaterThan(0);
    expect(late.summary!.stars).toBeLessThan(3);
  });

  it('mistakes: a wrong pluck keeps the target, a half bend never completes, picks are not clean', () => {
    const bend = generate('techniques', { instrument: 'guitar', level: 6, seed: 1, length: 2 });
    const fake = new FakeInput();
    const session = new GameSession({ exercise: bend, input: fake, metronome: { on: false } });
    const control = makeFakeControl(session, fake);
    session.start();
    fake.advance(control.technique({ mistake: 'pitch' }) + 0.3);
    expect(session.currentIndex).toBe(0);
    fake.advance(control.technique({ mistake: 'half' }) + 0.3);
    expect(session.currentIndex).toBe(0);
    fake.advance(control.technique({}) + 0.3);
    expect(session.currentIndex).toBe(1);
    session.dispose();

    const legato = generate('techniques', { instrument: 'guitar', level: 5, seed: 1, length: 2 });
    const f2 = new FakeInput();
    const s2 = new GameSession({ exercise: legato, input: f2, metronome: { on: false } });
    const c2 = makeFakeControl(s2, f2);
    s2.start();
    f2.advance(c2.technique({ mistake: 'pick' }) + 0.3);
    f2.advance(c2.technique({}) + 0.3);
    expect(s2.finished).toBe(true);
    expect(s2.summary!.cleanliness).toBe(0.5);
    s2.dispose();
  });

  it('fakeTechnique is deterministic and ends where the target asks', () => {
    const slide: TechniqueKind = { type: 'technique', technique: 'slide', path: [50, 54] };
    const a = fakeTechnique(1, slide);
    expect(fakeTechnique(1, slide)).toEqual(a);
    const tracks = a.events.filter((e) => e.type === 'track');
    expect(tracks.length).toBeGreaterThan(50);
    const last = tracks[tracks.length - 1];
    expect(last.type === 'track' && last.midi).toBeCloseTo(54);
  });
});

describe('Diana and Cohete sprites', () => {
  it('the rocket (two 16x16 frames), the target and the cabinet icon (8x8)', () => {
    expect(SPRITES.rocket.frames.length).toBe(2);
    for (const name of ['rocket', 'target']) for (const f of SPRITES[name].frames) expect([f[0].length, f.length]).toEqual([16, 16]);
    expect([SPRITES['icon-rocket'].frames[0][0].length, SPRITES['icon-rocket'].frames[0].length]).toEqual([8, 8]);
    // the rings of the target are really there: more than one colour in the first frame
    expect(new Set(SPRITES.target.frames[0].join('').replace(/\./g, '')).size).toBeGreaterThanOrEqual(4);
  });
});
