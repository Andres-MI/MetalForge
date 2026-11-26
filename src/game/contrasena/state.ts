/**
 * Contraseña's rules, pure (no Phaser, no audio): what is at stake on top of the Judge's verdicts.
 *
 * A RUN is `FLOORS` floors of `DOORS_PER_FLOOR` doors. Each door is one phrase (an ear Exercise) that its guardian plays and
 * the player repeats; the last door of a floor is the greater guardian (one note more). The scene resolves a door with
 * `resolve(...)` when the door's session finishes and then calls `completeDoor()` (next door, pace adapted) or, when the
 * last heart went, `failFloor()` ("Otra vez, más despacio": the SAME floor again, hearts refilled, slower and shorter;
 * never back to the menu; after `MAX_RESTARTS` retries the run is over).
 *
 * Door -> outcome (cleanliness beats speed):
 *   clean     every note right at the first try and without hearing the phrase again: +100 x multiplier, plus up to +40 for the
 *             time left; combo +1, clean streak +1
 *   assisted  opened with no wrong note but after hearing the phrase again: +70 x multiplier, combo kept, streak 0
 *   fumbled   opened but with wrong notes on the way: +40 x multiplier, combo halved, streak 0
 *   locked    time ran out or `MAX_WRONG` wrong notes (the door jams): combo 0, streak 0, one heart lost
 * The multiplier (x1..x5, +1 every 5 of combo) only grows with clean doors. A floor of clean doors only: `FLOOR_BONUS` x floor.
 */
import type { InstrumentId } from '../../model/instrument';
import { comboMultiplier, MAX_HEARTS, MAX_RESTARTS } from '../salto/state';
import { baseNoteSeconds, doorLimit, nextLength, nextNoteSeconds, recoverTempo, restartLength, restartNoteSeconds, restartTempo, type DoorOutcome } from './pace';

export { comboMultiplier, MAX_HEARTS, MAX_RESTARTS };
export type { DoorOutcome };
export const FLOORS = 3;
export const DOORS_PER_FLOOR = 3;
export const DOORS = FLOORS * DOORS_PER_FLOOR;
/** Wrong notes a door puts up with before it jams. */
export const MAX_WRONG = 3;
export const CLEAN_POINTS = 100;
export const ASSISTED_POINTS = 70;
export const FUMBLED_POINTS = 40;
export const SPEED_BONUS = 40;
export const FLOOR_BONUS = 300;

/** Weight of each outcome in the recent accuracy that sets the pace. */
const ACCURACY: Record<DoorOutcome, number> = { clean: 1, assisted: 0.75, fumbled: 0.5, locked: 0 };

export interface DoorPlan {
  floor: number;
  /** 1-based door within the floor, and 1-based over the whole run. */
  door: number;
  doorNo: number;
  /** The greater guardian of the floor (its phrase has one note more). */
  boss: boolean;
  notes: number;
  secondsPerNote: number;
  /** Seconds to answer, counted from the end of the guardian's melody. */
  limit: number;
  /** 1 = the level's tempo; below 1 after a restart. */
  tempoScale: number;
  retry: boolean;
  /** Doors started so far in the run including this one (seed variety). */
  attempt: number;
}

export interface DoorFacts {
  hits: number;
  total: number;
  wrongs: number;
  /** Times the player asked to hear the phrase again. */
  replays: number;
  /** Share of the time limit that was left when the door opened (0..1), for the speed bonus. */
  timeLeft?: number;
}

export interface DoorResolution {
  outcome: DoorOutcome;
  points: number;
  heartLost: boolean;
  /** True when this door took the last heart: the caller must call `failFloor()` instead of `completeDoor()`. */
  floorFailed: boolean;
}

export interface DoorEnd {
  floorDone: boolean;
  floorBonus: number;
  heartGained: boolean;
  /** True when the run is over (that was the last door of the last floor). */
  over: boolean;
}

export class ContrasenaRun {
  readonly baseNotes: number;
  readonly baseSeconds: number;
  seconds: number;
  length: number;
  tempoScale = 1;
  floor = 1;
  door = 1;
  attempt = 1;
  restarts = 0;
  hearts = MAX_HEARTS;
  score = 0;
  combo = 0;
  bestCombo = 0;
  /** Clean doors in a row (lengthens the phrases). */
  streak = 0;
  over = false;
  recentAccuracy: number | null = null;
  doorsOpened = 0;
  private retry = false;
  private last: DoorOutcome = 'clean';
  private floorClean = 0;
  private floorDoors = 0;

  constructor(baseNotes: number, instrument: InstrumentId) {
    this.baseNotes = baseNotes;
    this.baseSeconds = baseNoteSeconds(instrument);
    this.seconds = this.baseSeconds;
    this.length = baseNotes;
  }

  get multiplier(): number {
    return comboMultiplier(this.combo);
  }

  get doorNo(): number {
    return (this.floor - 1) * DOORS_PER_FLOOR + this.door;
  }

  plan(): DoorPlan {
    const boss = this.door === DOORS_PER_FLOOR;
    const notes = this.length + (boss ? 1 : 0);
    return {
      floor: this.floor,
      door: this.door,
      doorNo: this.doorNo,
      boss,
      notes,
      secondsPerNote: this.seconds,
      limit: doorLimit(notes, this.seconds),
      tempoScale: this.tempoScale,
      retry: this.retry,
      attempt: this.attempt,
    };
  }

  /** What happened at the door the guardian just finished. */
  resolve(f: DoorFacts): DoorResolution {
    if (this.over) return { outcome: 'locked', points: 0, heartLost: false, floorFailed: false };
    const opened = f.hits >= f.total;
    let outcome: DoorOutcome;
    let points = 0;
    if (!opened) {
      outcome = 'locked';
      this.combo = 0;
      this.streak = 0;
      this.hearts = Math.max(0, this.hearts - 1);
    } else if (f.wrongs > 0) {
      outcome = 'fumbled';
      points = FUMBLED_POINTS * this.multiplier;
      this.combo = Math.floor(this.combo / 2);
      this.streak = 0;
    } else if (f.replays > 0) {
      outcome = 'assisted';
      points = ASSISTED_POINTS * this.multiplier;
      this.streak = 0;
    } else {
      outcome = 'clean';
      points = (CLEAN_POINTS + Math.round(SPEED_BONUS * Math.min(1, Math.max(0, f.timeLeft ?? 0)))) * this.multiplier;
      this.combo++;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.streak++;
      this.floorClean++;
    }
    if (opened) this.doorsOpened++;
    this.score += points;
    this.floorDoors++;
    this.last = outcome;
    this.recentAccuracy = this.recentAccuracy === null ? ACCURACY[outcome] : 0.6 * ACCURACY[outcome] + 0.4 * this.recentAccuracy;
    return { outcome, points, heartLost: outcome === 'locked', floorFailed: outcome === 'locked' && this.hearts === 0 };
  }

  /** Moves on after a door that did not take the last heart: adapts the pace and opens the next door (or ends the floor / run). */
  completeDoor(): DoorEnd {
    const acc = this.recentAccuracy ?? 1;
    this.seconds = nextNoteSeconds(this.seconds, acc, this.baseSeconds);
    this.length = nextLength(this.length, this.baseNotes, this.last, this.streak);
    if (this.last === 'clean' && this.streak >= 2) this.streak = 0; // the next length step needs two more clean doors
    if (this.last === 'clean' || this.last === 'assisted') this.tempoScale = recoverTempo(this.tempoScale);
    this.retry = false;
    this.attempt++;
    if (this.door < DOORS_PER_FLOOR) {
      this.door++;
      return { floorDone: false, floorBonus: 0, heartGained: false, over: false };
    }
    const flawless = this.floorClean === DOORS_PER_FLOOR;
    const floorBonus = flawless ? FLOOR_BONUS * this.floor : 0;
    this.score += floorBonus;
    const accuracy = this.floorDoors ? this.floorClean / this.floorDoors : 0;
    const heartGained = accuracy >= 0.9 && this.hearts < MAX_HEARTS;
    if (heartGained) this.hearts++;
    this.resetFloor();
    if (this.floor >= FLOORS) {
      this.over = true;
      return { floorDone: true, floorBonus, heartGained, over: true };
    }
    this.floor++;
    this.door = 1;
    return { floorDone: true, floorBonus, heartGained, over: false };
  }

  /** All hearts lost: the same floor again from its first door, hearts refilled, slower and shorter. Over when the retries ran out. */
  failFloor(): { over: boolean } {
    // The points of the lost attempt stay (as in Portero); the floor starts again from zero.
    this.resetFloor();
    this.combo = 0;
    this.streak = 0;
    if (this.restarts >= MAX_RESTARTS) {
      this.over = true;
      return { over: true };
    }
    this.restarts++;
    this.attempt++;
    this.retry = true;
    this.hearts = MAX_HEARTS;
    this.door = 1;
    this.seconds = restartNoteSeconds(this.seconds, this.baseSeconds);
    this.length = restartLength(this.length, this.baseNotes);
    this.tempoScale = restartTempo(this.tempoScale);
    return { over: false };
  }

  private resetFloor(): void {
    this.floorClean = 0;
    this.floorDoors = 0;
  }
}
