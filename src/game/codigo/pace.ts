/**
 * Adaptive fall time of Código's enemies (pure). The level fixes how many seconds an enemy takes to fall to the
 * firewall; during a run the time shrinks while the play is fast and clean and grows when it is slow or fails, inside the
 * band of the shared adaptive rule (60 %..150 % of the base; see `game/ninja/pace.ts`, the same rule for any
 * "time per enemy"). Bass gets 20 % more time (low notes are recognised later).
 */
import type { InstrumentId } from '../../model/instrument';

export { limitRange, nextLimit as nextFall, restartLimit as restartFall, targetPerformance } from '../ninja/pace';

export const BASS_FALL_FACTOR = 1.2;
/** Enemies on screen at once at most; a new one appears every `fall / MAX_ON_SCREEN` seconds. */
export const MAX_ON_SCREEN = 3;

/** Seconds an enemy takes to fall at a level: 12 s at level 1 down to 6.6 s at level 10 (x1.2 for bass). */
export function baseFall(level: number, instrument: InstrumentId): number {
  const lv = Math.min(10, Math.max(1, Math.round(level)));
  const s = 12 - 0.6 * (lv - 1);
  return Math.round(s * (instrument === 'guitar' ? 1 : BASS_FALL_FACTOR) * 100) / 100;
}

/** Seconds between the appearance of two enemies when the lowest one is not killed. */
export function spawnGap(fall: number): number {
  return Math.round((fall / MAX_ON_SCREEN) * 100) / 100;
}
