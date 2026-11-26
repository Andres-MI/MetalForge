/**
 * Adaptive time per gate for Cohete (pure). Same idea as Ninja's pace (the limit follows the recent play inside a band
 * around the level's base; a restart gives more time), with a longer base: a technique takes a second or two to play.
 * Bass gets 20 % more time (low notes are recognised later).
 */
import type { InstrumentId } from '../../model/instrument';
import { BASS_TIME_FACTOR, limitRange, nextLimit, restartLimit } from '../ninja/pace';

export { limitRange, nextLimit, restartLimit };

/** Seconds from a gate appearing to reaching the rocket: 11 s at level 1 down to 6.5 s at level 9 (x1.2 for bass). Level 10 is on the beat. */
export function baseLimit(level: number, instrument: InstrumentId): number {
  const lv = Math.min(10, Math.max(1, Math.round(level)));
  const s = 11 - 0.5 * (lv - 1);
  return Math.round(s * (instrument === 'guitar' ? 1 : BASS_TIME_FACTOR) * 100) / 100;
}

/**
 * Performance of one gate, 0..1: crashed 0; otherwise 1 - 0.6 * r/L (1 at once, 0.4 at the last moment), halved when the
 * technique was not clean (retries, a pick instead of a legato, a bend off by more than 15 cents).
 */
export function gatePerformance(reaction: number, limit: number, clean: boolean, crashed: boolean): number {
  if (crashed) return 0;
  const speed = 1 - 0.6 * Math.min(1, Math.max(0, reaction / limit));
  return clean ? speed : speed * 0.5;
}
