/**
 * Adaptive pace of Contraseña (pure). Three things move with how the player is doing, always inside a band around the
 * level's base:
 *  - SECONDS PER NOTE the player has to answer (smaller = harder), same rules as Portero's seconds per shot;
 *  - the LENGTH of the phrase (more notes = harder): +1 after two clean doors in a row, -1 after a door that was not clean;
 *    at most 2 notes over the level's phrase and 1 under it (never fewer than 2);
 *  - the TEMPO SCALE of the guardian's melody (1 = the level's tempo): a restart plays it slower, clean doors win it back.
 * Losing a floor ("Otra vez, más despacio") always makes all three easier. A bass gets about 20 % more time to answer.
 */
import type { InstrumentId } from '../../model/instrument';
import { nextShotSeconds, restartShotSeconds, shotRange, BASS_TIME_FACTOR, isBass } from '../portero/pace';

export { shotRange as secondsRange };

/** Base seconds per note of the phrase (guitar); the answer to a phrase of n notes has `n x this + GRACE` seconds. */
export const NOTE_SECONDS = 2.4;
/** Seconds added to every door: finding the first note after the guardian is silent. */
export const GRACE_SECONDS = 2;
export const MAX_EXTRA_NOTES = 2;
export const MIN_NOTES = 2;
export const RESTART_TEMPO = 0.85;
export const MIN_TEMPO = 0.6;
export const TEMPO_RECOVERY = 0.05;

export type DoorOutcome = 'clean' | 'assisted' | 'fumbled' | 'locked';

const round1 = (x: number) => Math.round(x * 10) / 10;

export function baseNoteSeconds(instrument: InstrumentId): number {
  return round1(isBass(instrument) ? NOTE_SECONDS * BASS_TIME_FACTOR : NOTE_SECONDS);
}

/** Seconds the player has to answer a phrase of `notes` notes, counted from the moment the guardian goes silent. */
export function doorLimit(notes: number, secondsPerNote: number): number {
  return round1(notes * secondsPerNote + GRACE_SECONDS);
}

export const nextNoteSeconds = nextShotSeconds;
export const restartNoteSeconds = restartShotSeconds;

export interface LengthRange {
  min: number;
  max: number;
}

export function lengthRange(base: number): LengthRange {
  return { min: Math.max(MIN_NOTES, base - 1), max: base + MAX_EXTRA_NOTES };
}

/** Notes of the next door: +1 after a clean door when `cleanStreak` (counting it) reaches 2, -1 after a door that was not clean. */
export function nextLength(current: number, base: number, outcome: DoorOutcome, cleanStreak: number): number {
  const r = lengthRange(base);
  if (outcome === 'clean' && cleanStreak >= 2) return Math.min(r.max, current + 1);
  if (outcome === 'fumbled' || outcome === 'locked') return Math.max(r.min, current - 1);
  return Math.min(r.max, Math.max(r.min, current));
}

/** After losing a floor: one note fewer (down to the floor of the band). */
export function restartLength(current: number, base: number): number {
  return Math.max(lengthRange(base).min, current - 1);
}

export function restartTempo(scale: number): number {
  return Math.max(MIN_TEMPO, Math.round(scale * RESTART_TEMPO * 100) / 100);
}

export function recoverTempo(scale: number): number {
  return Math.min(1, Math.round((scale + TEMPO_RECOVERY) * 100) / 100);
}
