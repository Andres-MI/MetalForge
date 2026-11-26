import { describe, expect, it } from 'vitest';
import { baseNoteSeconds, doorLimit, lengthRange, nextLength, nextNoteSeconds, recoverTempo, restartLength, restartNoteSeconds, restartTempo, secondsRange } from '../src/game/contrasena/pace';
import { ASSISTED_POINTS, CLEAN_POINTS, ContrasenaRun, DOORS, DOORS_PER_FLOOR, FLOOR_BONUS, FLOORS, FUMBLED_POINTS, MAX_HEARTS, MAX_RESTARTS, SPEED_BONUS } from '../src/game/contrasena/state';

const clean = (run: ContrasenaRun, timeLeft = 0) => run.resolve({ hits: run.plan().notes, total: run.plan().notes, wrongs: 0, replays: 0, timeLeft });
const lock = (run: ContrasenaRun) => run.resolve({ hits: 0, total: run.plan().notes, wrongs: 0, replays: 0 });

describe('Contraseña pace (pure)', () => {
  it('time to answer: a base per note (a bass 20 % more) and a grace for the whole door', () => {
    expect(baseNoteSeconds('guitar')).toBe(2.4);
    expect(baseNoteSeconds('bass4')).toBe(2.9);
    expect(baseNoteSeconds('bass5')).toBe(2.9);
    expect(doorLimit(4, 2.4)).toBe(11.6);
    expect(doorLimit(2, 2.4)).toBe(6.8);
  });

  it('seconds per note go down with accuracy, up with mistakes, and stay inside the band', () => {
    expect(nextNoteSeconds(2.4, 1, 2.4)).toBe(2.2);
    expect(nextNoteSeconds(2.4, 0.7, 2.4)).toBe(2.4);
    expect(nextNoteSeconds(2.4, 0.1, 2.4)).toBe(2.8);
    const r = secondsRange(2.4);
    let s = 2.4;
    for (let i = 0; i < 40; i++) s = nextNoteSeconds(s, 1, 2.4);
    expect(s).toBe(r.min);
    for (let i = 0; i < 40; i++) s = nextNoteSeconds(s, 0, 2.4);
    expect(s).toBe(r.max);
  });

  it('a restart always gives more time, up to 1.6x', () => {
    expect(restartNoteSeconds(2.4, 2.4)).toBe(2.9);
    let s = 2.4;
    for (let i = 0; i < 12; i++) s = restartNoteSeconds(s, 2.4);
    expect(s).toBe(3.8);
  });

  it('length: +1 after two clean doors, -1 after a door that was not clean, inside base-1 .. base+2 and never under 2', () => {
    expect(lengthRange(4)).toEqual({ min: 3, max: 6 });
    expect(lengthRange(2)).toEqual({ min: 2, max: 4 });
    expect(nextLength(4, 4, 'clean', 1)).toBe(4);
    expect(nextLength(4, 4, 'clean', 2)).toBe(5);
    expect(nextLength(6, 4, 'clean', 9)).toBe(6);
    expect(nextLength(4, 4, 'assisted', 0)).toBe(4);
    expect(nextLength(4, 4, 'fumbled', 0)).toBe(3);
    expect(nextLength(3, 4, 'locked', 0)).toBe(3);
    expect(nextLength(2, 2, 'locked', 0)).toBe(2);
    expect(restartLength(5, 4)).toBe(4);
    expect(restartLength(3, 4)).toBe(3);
  });

  it('tempo scale: a restart slows the guardian down (to 60 % at most), clean doors win it back', () => {
    expect(restartTempo(1)).toBe(0.85);
    expect(restartTempo(0.85)).toBe(0.72);
    expect(restartTempo(0.65)).toBe(0.6);
    expect(recoverTempo(0.72)).toBe(0.77);
    expect(recoverTempo(0.98)).toBe(1);
  });
});

describe('Contraseña run (pure)', () => {
  it('starts on floor 1, door 1, with full hearts and the base pace; the last door of a floor is the greater guardian (one note more)', () => {
    const run = new ContrasenaRun(4, 'guitar');
    const p = run.plan();
    expect([p.floor, p.door, p.doorNo, p.notes, p.secondsPerNote, p.limit, p.tempoScale, p.retry, p.boss]).toEqual([1, 1, 1, 4, 2.4, 11.6, 1, false, false]);
    expect(run.hearts).toBe(MAX_HEARTS);
    expect(DOORS).toBe(FLOORS * DOORS_PER_FLOOR);
    for (let i = 0; i < DOORS_PER_FLOOR - 1; i++) {
      clean(run);
      run.completeDoor();
    }
    expect(run.plan().boss).toBe(true);
    expect(run.plan().notes).toBe(run.length + 1);
  });

  it('scores: clean doors win more (and the time left a little), assisted less, fumbled least; only clean doors build the combo', () => {
    const run = new ContrasenaRun(4, 'guitar');
    expect(clean(run, 0).points).toBe(CLEAN_POINTS);
    expect(run.combo).toBe(1);
    run.completeDoor();
    expect(clean(run, 1).points).toBe(CLEAN_POINTS + SPEED_BONUS);
    run.completeDoor();
    const a = run.resolve({ hits: 4, total: 4, wrongs: 0, replays: 1, timeLeft: 1 });
    expect([a.outcome, a.points, run.combo]).toEqual(['assisted', ASSISTED_POINTS, 2]);
    const run2 = new ContrasenaRun(4, 'guitar');
    for (let i = 0; i < 2; i++) {
      clean(run2);
      run2.completeDoor();
    }
    const f = run2.resolve({ hits: 5, total: 5, wrongs: 2, replays: 0, timeLeft: 1 });
    expect([f.outcome, f.points, run2.combo]).toEqual(['fumbled', FUMBLED_POINTS, 1]);
    expect(CLEAN_POINTS).toBeGreaterThan(ASSISTED_POINTS);
    expect(ASSISTED_POINTS).toBeGreaterThan(FUMBLED_POINTS);
    // Cleanliness beats speed: a fumbled door with the whole time left is worth less than a clean one with none.
    expect(FUMBLED_POINTS + SPEED_BONUS).toBeLessThan(CLEAN_POINTS);
  });

  it('the multiplier grows every 5 clean doors in a row and a locked door breaks the combo and costs a heart', () => {
    const run = new ContrasenaRun(4, 'guitar');
    for (let i = 0; i < 5; i++) {
      clean(run);
      run.completeDoor();
    }
    expect(run.multiplier).toBe(2);
    expect(run.bestCombo).toBe(5);
    const r = lock(run);
    expect([r.outcome, r.heartLost, r.floorFailed, run.hearts, run.combo]).toEqual(['locked', true, false, MAX_HEARTS - 1, 0]);
    expect(run.bestCombo).toBe(5);
  });

  it('two clean doors lengthen the phrase, a mistake shortens it, and the seconds per note follow the accuracy', () => {
    const run = new ContrasenaRun(4, 'guitar');
    clean(run);
    run.completeDoor();
    expect(run.length).toBe(4);
    clean(run);
    run.completeDoor();
    expect(run.length).toBe(5);
    expect(run.seconds).toBeLessThan(2.4);
    run.resolve({ hits: 4, total: 4, wrongs: 1, replays: 0 });
    run.completeDoor();
    expect(run.length).toBe(4);
    expect(run.seconds).toBeGreaterThanOrEqual(secondsRange(2.4).min);
  });

  it('all hearts lost: the same floor again from its first door, hearts refilled, slower, shorter and with a slower guardian; never over before the retries run out', () => {
    const run = new ContrasenaRun(4, 'guitar');
    for (let i = 0; i < DOORS_PER_FLOOR; i++) {
      clean(run);
      run.completeDoor();
    }
    expect([run.floor, run.door]).toEqual([2, 1]);
    const before = { seconds: run.seconds, length: run.length };
    lock(run);
    run.completeDoor();
    lock(run);
    run.completeDoor();
    expect(run.door).toBe(3);
    const last = lock(run);
    expect(last.floorFailed).toBe(true);
    expect(run.failFloor()).toEqual({ over: false });
    expect([run.floor, run.door, run.hearts, run.restarts]).toEqual([2, 1, MAX_HEARTS, 1]);
    const p = run.plan();
    expect(p.retry).toBe(true);
    expect(p.tempoScale).toBeLessThan(1);
    expect(run.seconds).toBeGreaterThan(before.seconds);
    expect(run.length).toBeLessThanOrEqual(before.length);
    expect(run.combo).toBe(0);
    // After the retry the next door is not a retry any more.
    clean(run);
    run.completeDoor();
    expect(run.plan().retry).toBe(false);
  });

  it('after MAX_RESTARTS lost floors the run is over; the score stays', () => {
    const run = new ContrasenaRun(4, 'guitar');
    clean(run);
    run.completeDoor();
    const score = run.score;
    for (let k = 0; k < MAX_RESTARTS; k++) {
      while (!lock(run).floorFailed) run.completeDoor();
      expect(run.failFloor().over, `restart ${k + 1}`).toBe(false);
    }
    while (!lock(run).floorFailed) run.completeDoor();
    expect(run.failFloor().over).toBe(true);
    expect(run.over).toBe(true);
    expect(run.score).toBe(score);
    expect(lock(run).heartLost).toBe(false);
  });

  it('a floor of clean doors gives its bonus and a heart back when one was missing; the last floor ends the run', () => {
    const run = new ContrasenaRun(4, 'guitar');
    lock(run); // lose a heart on floor 1, door 1
    run.completeDoor();
    clean(run);
    run.completeDoor();
    clean(run);
    const mid = run.completeDoor();
    expect(mid.floorDone).toBe(true);
    expect(mid.floorBonus).toBe(0); // not flawless
    expect(mid.heartGained).toBe(false); // 2 of 3 clean
    expect([run.floor, run.door]).toEqual([2, 1]);
    for (let i = 0; i < DOORS_PER_FLOOR; i++) {
      clean(run);
      const end = run.completeDoor();
      if (i === DOORS_PER_FLOOR - 1) {
        expect(end.floorDone).toBe(true);
        expect(end.floorBonus).toBe(FLOOR_BONUS * 2);
        expect(end.heartGained).toBe(true);
      }
    }
    expect(run.hearts).toBe(MAX_HEARTS);
    for (let i = 0; i < DOORS_PER_FLOOR; i++) {
      clean(run);
      const end = run.completeDoor();
      if (i === DOORS_PER_FLOOR - 1) expect(end.over).toBe(true);
    }
    expect(run.over).toBe(true);
    expect(run.doorsOpened).toBe(DOORS - 1);
  });
});
