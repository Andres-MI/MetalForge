/**
 * Código's rules, pure (no Phaser, no audio). Note names fall like words in a typing game; sounding the note of the
 * LOWEST enemy destroys it. The Judge underneath is untimed and its targets are the enemies in order of appearance, so
 * the lowest enemy is always the one it waits for: a note that belongs to a higher one is a wrong note for the lowest
 * (clean play over speed). Time is injected (`now` in seconds), never read here.
 *
 * A RUN is `WAVES` waves; each wave is one untimed Exercise.
 *   - destroy an enemy        +100 x multiplier x height (1.5 at the top of the screen down to 1.0 at the firewall); combo +1
 *   - destroy after a wrong   +50 x multiplier, combo not increased
 *   - wrong note              combo halved (no heart lost)
 *   - enemy reaches the wall  -1 heart, combo 0, the target counts as missed (`skipCurrent`)
 *   - multiplier x1..x5       +1 every 5 clean kills in a row
 *   - all hearts lost         the SAME wave again, with 25 % more fall time, hearts refilled (never back to the menu);
 *                             after `MAX_RESTARTS` retries the run ends
 *   - wave completed          +300 x wave when flawless; +1 heart when its accuracy is >= 90 %
 * The fall time adapts after each enemy (see pace.ts). At most `MAX_ON_SCREEN` enemies fall at once.
 */
import { baseFall, MAX_ON_SCREEN, nextFall, restartFall, spawnGap, targetPerformance } from './pace';
import type { Exercise } from '../../model/exercise';
import type { InstrumentId } from '../../model/instrument';

export const MAX_HEARTS = 3;
export const WAVES = 3;
export const MAX_RESTARTS = 3;
export const KILL_POINTS = 100;
export const CLUMSY_POINTS = 50;
export const FLAWLESS_BONUS = 300;
export const MAX_MULTIPLIER = 5;
/** A wrong note this soon after an enemy appeared or the previous one died is not punished (it may still be ringing). */
export const WRONG_GRACE = 0.25;
/** When the screen empties the next enemy comes this many seconds later (not after the whole gap). */
export const NEXT_DELAY = 0.6;
/** Seconds between the arrivals of two consecutive enemies at the firewall, at least. */
export const ARRIVAL_GAP = 0.5;

/** Columns the enemies fall in. Consecutive enemies are 3 columns apart, so the three on screen never overlap. */
export const LANES = 4;

export const comboMultiplier = (combo: number): number => Math.min(MAX_MULTIPLIER, 1 + Math.floor(Math.max(0, combo) / 5));

/** Height factor: 1.5 for an enemy still at the top, 1.0 one that is about to land. */
export const heightFactor = (progress: number): number => 1 + 0.5 * (1 - Math.min(1, Math.max(0, progress)));

export const laneFor = (index: number, wave: number): number => (index * 3 + wave) % LANES;

export interface Foe {
  /** Index of its target in the wave's exercise. */
  index: number;
  spawnedAt: number;
  /** Seconds it takes to fall (fixed at its appearance). */
  fall: number;
  wrongs: number;
}

export type KillResult = { points: number; clean: boolean; progress: number };

export interface WaveEnd {
  accuracy: number;
  bonus: number;
  heartGained: boolean;
  over: boolean;
}

export interface WaveFail {
  over: boolean;
  fall: number;
}

export class CodigoRun {
  readonly level: number;
  readonly baseFall: number;
  /** Seconds an enemy appearing now takes to fall. */
  fall: number;
  wave = 1;
  attempt = 1;
  restarts = 0;
  hearts = MAX_HEARTS;
  score = 0;
  combo = 0;
  bestCombo = 0;
  over = false;
  /** Falling enemies, the lowest (oldest) first. */
  field: Foe[] = [];
  /** Enemies of the wave and how many have appeared. */
  total = 0;
  next = 0;
  private nextSpawnAt = 0;
  private lastKillAt = -Infinity;
  private recent: number[] = [];
  private kills = 0;
  private cleanKills = 0;
  private landings = 0;

  constructor(level: number, instrument: InstrumentId) {
    this.level = level;
    this.baseFall = baseFall(level, instrument);
    this.fall = this.baseFall;
  }

  get multiplier(): number {
    return comboMultiplier(this.combo);
  }

  /** The enemy the player must destroy now. */
  get lowest(): Foe | null {
    return this.field[0] ?? null;
  }

  /** Starts (or repeats) a wave of `total` enemies; the first appears at `now + delay`. */
  begin(total: number, now: number, delay = 0): void {
    this.total = total;
    this.next = 0;
    this.field = [];
    this.nextSpawnAt = now + delay;
    this.lastKillAt = -Infinity;
    this.kills = this.cleanKills = this.landings = 0;
  }

  /** Time for the next enemy to appear. */
  spawnDue(now: number): boolean {
    return !this.over && this.next < this.total && this.field.length < MAX_ON_SCREEN && now >= this.nextSpawnAt;
  }

  spawn(now: number): Foe {
    // Order of appearance is the order to play: a newer enemy never reaches the firewall before (or with) the one
    // ahead of it, even after the pace has sped up, so the lowest enemy on screen is always the oldest one.
    const ahead = this.field[this.field.length - 1];
    const fall = ahead ? Math.max(this.fall, ahead.spawnedAt + ahead.fall + ARRIVAL_GAP - now) : this.fall;
    const foe: Foe = { index: this.next++, spawnedAt: now, fall, wrongs: 0 };
    this.field.push(foe);
    this.nextSpawnAt = now + spawnGap(this.fall);
    return foe;
  }

  /** How far an enemy has fallen: 0 at the top, 1 at the firewall. */
  progress(foe: Foe, now: number): number {
    return Math.min(1, Math.max(0, (now - foe.spawnedAt) / foe.fall));
  }

  /** The lowest enemy reached the firewall. */
  landed(now: number): boolean {
    const f = this.lowest;
    return !this.over && !!f && this.progress(f, now) >= 1;
  }

  /** A wrong note: combo halved, no heart. False when it was ignored (grace). */
  wrong(now: number): boolean {
    const f = this.lowest;
    if (!f || this.over || now < Math.max(f.spawnedAt, this.lastKillAt) + WRONG_GRACE) return false;
    f.wrongs++;
    this.combo = Math.floor(this.combo / 2);
    return true;
  }

  /**
   * The right note arrived for the target `index` (always the lowest enemy's). If the player was faster than the
   * spawning and the enemy had not appeared yet, it appears and dies at once at the top.
   */
  kill(index: number, now: number): KillResult | null {
    if (this.over) return null;
    let foe = this.field.find((f) => f.index === index);
    if (!foe) {
      if (index !== this.next || this.next >= this.total) return null;
      foe = this.spawn(now);
    }
    const progress = this.progress(foe, now);
    const clean = foe.wrongs === 0;
    const points = clean ? Math.round(KILL_POINTS * this.multiplier * heightFactor(progress)) : CLUMSY_POINTS * this.multiplier;
    if (clean) {
      this.combo++;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.cleanKills++;
    }
    this.score += points;
    this.kills++;
    this.lastKillAt = now;
    this.remove(foe, now, targetPerformance(progress, 1, foe.wrongs, false));
    return { points, clean, progress };
  }

  /** The lowest enemy hit the firewall. Returns true when that took the last heart (the wave must be abandoned). */
  land(now: number): boolean {
    const f = this.lowest;
    if (!f || this.over) return false;
    this.landings++;
    this.combo = 0;
    this.hearts = Math.max(0, this.hearts - 1);
    this.remove(f, now, 0);
    return this.hearts === 0;
  }

  /** Every enemy of the wave has appeared and gone. */
  get waveDone(): boolean {
    return this.next >= this.total && this.field.length === 0;
  }

  private remove(foe: Foe, now: number, perf: number): void {
    this.field = this.field.filter((f) => f !== foe);
    this.recent.push(perf);
    this.fall = nextFall(this.fall, this.recent, this.baseFall);
    // An empty screen does not wait for the whole gap: the next enemy comes soon.
    if (!this.field.length) this.nextSpawnAt = Math.min(this.nextSpawnAt, now + NEXT_DELAY);
  }

  /** The wave was completed with hearts left. */
  completeWave(): WaveEnd {
    const total = this.kills + this.landings;
    const accuracy = total ? this.cleanKills / total : 0;
    const flawless = total > 0 && this.cleanKills === total;
    const bonus = flawless ? FLAWLESS_BONUS * this.wave : 0;
    this.score += bonus;
    const heartGained = accuracy >= 0.9 && this.hearts < MAX_HEARTS;
    if (heartGained) this.hearts++;
    this.field = [];
    if (this.wave >= WAVES) {
      this.over = true;
      return { accuracy, bonus, heartGained, over: true };
    }
    this.wave++;
    this.attempt++;
    return { accuracy, bonus, heartGained, over: false };
  }

  /** All hearts lost: the same wave again, slower, hearts refilled. Over when the retries ran out. */
  failWave(): WaveFail {
    this.field = [];
    this.combo = 0;
    if (this.restarts >= MAX_RESTARTS) {
      this.over = true;
      return { over: true, fall: this.fall };
    }
    this.restarts++;
    this.attempt++;
    this.hearts = MAX_HEARTS;
    this.fall = restartFall(this.fall, this.baseFall);
    this.recent = [];
    return { over: false, fall: this.fall };
  }
}

/** The Exercise the Judge gets: the generated one without clock (level 10 asks for a tempo, the arcade has its own pressure). */
export function untimedWave(base: Exercise): Exercise {
  if (!base.timed) return base;
  const { bpm: _bpm, ...rest } = base;
  return { ...rest, id: `${base.id}:codigo`, timed: false, targets: base.targets.map(({ beat: _beat, ...t }) => t) };
}
