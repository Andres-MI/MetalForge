import { describe, expect, it } from 'vitest';
import { bpmRange } from '../src/game/concierto/pace';
import {
  CLEAN_POINTS,
  CLUMSY_ENERGY,
  CLUMSY_POINTS,
  ConciertoRun,
  FLAWLESS_BONUS,
  HIT_ENERGY,
  LIGHTS_ENERGY,
  LIGHTS_POINTS,
  MAX_ENERGY,
  MAX_RESTARTS,
  MISS_ENERGY,
  ROUNDS,
  START_ENERGY,
  STAGES,
  stageIndex,
  stageOf,
  WRONG_ENERGY,
} from '../src/game/concierto/state';

describe('Concierto: the venue grows with the energy', () => {
  it('garage, bar, hall and stadium at their thresholds', () => {
    expect(STAGES.map((s) => s.id)).toEqual(['garage', 'bar', 'hall', 'stadium']);
    expect([0, 29, 30, 54, 55, 79, 80, 100].map(stageOf)).toEqual(['garage', 'garage', 'bar', 'bar', 'hall', 'hall', 'stadium', 'stadium']);
    expect(stageIndex(START_ENERGY)).toBe(1);
  });

  it('clean strokes fill the crowd up to the stadium, never past the maximum', () => {
    const run = new ConciertoRun(60);
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      run.resolve('hit');
      seen.add(run.stage);
    }
    expect(run.energy).toBe(MAX_ENERGY);
    expect(run.stage).toBe('stadium');
    expect(seen).toContain('hall');
    expect(run.peakStage).toBe(3);
  });
});

describe('Concierto: scoring (cleanliness before speed)', () => {
  it('a hit scores with the multiplier, early/late halves the combo', () => {
    const run = new ConciertoRun(60);
    for (let i = 0; i < 5; i++) run.resolve('hit');
    expect(run.score).toBe(CLEAN_POINTS * 5);
    expect(run.multiplier).toBe(2);
    const r = run.resolve('late');
    expect(r.outcome).toBe('clumsy');
    expect(r.points).toBe(CLUMSY_POINTS * 2);
    expect(r.energyDelta).toBe(CLUMSY_ENERGY);
    expect(run.combo).toBe(Math.floor(5 / 2));
  });

  it('a clean change after a different chord lights the venue; the same chord or a dirty one does not', () => {
    const run = new ConciertoRun(60);
    const lit = run.resolve('hit', { chordStroke: true, change: true, clean: true });
    expect(lit.outcome).toBe('lights');
    expect(lit.lights).toBe(true);
    expect(lit.points).toBe(CLEAN_POINTS + LIGHTS_POINTS);
    expect(lit.energyDelta).toBe(HIT_ENERGY + LIGHTS_ENERGY);
    expect(run.lights).toBe(1);
    expect(run.resolve('hit', { chordStroke: true, change: false, clean: true }).lights).toBe(false);
    expect(run.resolve('hit', { chordStroke: true, change: true, clean: false }).lights).toBe(false);
    expect(run.resolve('hit', { change: true, clean: true }).lights).toBe(false);
    expect(run.resolve('late', { chordStroke: true, change: true, clean: true }).lights).toBe(false);
  });

  it('strokes over a missed chord score nothing, add no energy and leave the combo alone', () => {
    const run = new ConciertoRun(60);
    run.resolve('hit');
    run.resolve('wrong', { chordStroke: true, change: true });
    expect(run.combo).toBe(0);
    const score = run.score;
    const energy = run.energy;
    const r = run.resolve('hit', { offChord: true });
    expect(r.outcome).toBe('muffled');
    expect(r.points).toBe(0);
    expect(run.score).toBe(score);
    expect(run.energy).toBe(energy);
    expect(run.combo).toBe(0);
    // a miss over a missed chord is still a miss
    expect(run.resolve('miss', { offChord: true }).energyDelta).toBe(-MISS_ENERGY);
  });

  it('the tempo never changes the points of a stroke', () => {
    const slow = new ConciertoRun(48);
    const fast = new ConciertoRun(80);
    for (let i = 0; i < 12; i++) {
      slow.resolve('hit');
      fast.resolve('hit');
    }
    expect(slow.score).toBe(fast.score);
  });

  it('misses and wrong chords drain the crowd and break the combo', () => {
    const run = new ConciertoRun(60);
    run.resolve('hit');
    run.resolve('hit');
    expect(run.resolve('miss').energyDelta).toBe(-MISS_ENERGY);
    expect(run.combo).toBe(0);
    expect(run.resolve('wrong').energyDelta).toBe(-WRONG_ENERGY);
    expect(run.bestCombo).toBe(2);
  });
});

describe('Concierto: losing restarts slower, never the menu', () => {
  it('an empty venue fails the round, refills the crowd and slows the tempo; after the retries the run is over', () => {
    const run = new ConciertoRun(66);
    let bpm = run.bpm;
    for (let fails = 1; fails <= MAX_RESTARTS; fails++) {
      let failed = false;
      for (let i = 0; i < 20 && !failed; i++) failed = run.resolve('miss').roundFailed;
      expect(failed).toBe(true);
      const f = run.failRound();
      expect(f.over).toBe(false);
      expect(f.bpm).toBeLessThan(bpm);
      bpm = f.bpm;
      expect(run.energy).toBe(START_ENERGY);
      expect(run.plan().retry).toBe(true);
      expect(run.round).toBe(1);
    }
    let failed = false;
    for (let i = 0; i < 20 && !failed; i++) failed = run.resolve('miss').roundFailed;
    expect(run.failRound().over).toBe(true);
    expect(run.over).toBe(true);
  });

  it('silence alone empties the venue within a handful of strokes', () => {
    const run = new ConciertoRun(60);
    let n = 0;
    while (!run.resolve('miss').roundFailed) n++;
    expect(n + 1).toBeLessThanOrEqual(Math.ceil(START_ENERGY / MISS_ENERGY));
  });
});

describe('Concierto: songs and adaptive tempo', () => {
  it('a flawless song earns the bonus and speeds the next one up inside the band', () => {
    const run = new ConciertoRun(60);
    for (let i = 0; i < 10; i++) run.resolve('hit');
    const before = run.score;
    const end = run.completeRound();
    expect(end.bonus).toBe(FLAWLESS_BONUS);
    expect(run.score).toBe(before + FLAWLESS_BONUS);
    expect(end.over).toBe(false);
    expect(end.bpm).toBeGreaterThan(60);
    expect(end.bpm).toBeLessThanOrEqual(bpmRange(60).max);
    expect(run.round).toBe(2);
  });

  it('a sloppy song slows the next one down, a retry slower still, and the run ends after the last song', () => {
    const run = new ConciertoRun(60);
    for (let i = 0; i < 3; i++) run.resolve('hit');
    run.resolve('miss');
    for (let i = 0; i < 3; i++) run.resolve('late');
    run.resolve('miss');
    run.resolve('miss');
    const end = run.completeRound();
    expect(end.accuracy).toBeLessThan(0.6);
    expect(end.bonus).toBe(0);
    expect(end.bpm).toBeLessThan(60);
    for (let r = 2; r <= ROUNDS; r++) {
      run.resolve('hit');
      const e = run.completeRound();
      expect(e.over).toBe(r === ROUNDS);
    }
    expect(run.over).toBe(true);
  });
});
