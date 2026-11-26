/**
 * Cohete's rules, pure (no Phaser, no audio; time injected). The rocket flies through a cave whose gaps ask for a
 * technique (slide, legato, bend). The Judge underneath is untimed (it waits for the player) up to level 9, with the
 * arcade's own clock on top: a gate takes `limit` seconds to reach the rocket. Level 10 is timed: the gates arrive on
 * the beat and a gate that was not passed when it arrives is a crash, judged by the shared Judge.
 *
 * A RUN is `WAVES` stretches of cave; each one is one Exercise judged by the shared Judge.
 *   - gate passed CLEAN      +100 x multiplier x speed (1.0..1.25: speed is worth little) ; combo +1
 *   - gate passed unclean    +50 x multiplier, combo not increased (a retry, a pick instead of a legato, a bend more than
 *                            15 cents off): cleanliness is worth more than speed
 *   - wrong attempt          combo halved (no heart lost)
 *   - gate reaches the rocket (time over, or wrong/miss on the beat): crash, -1 heart, combo 0, target skipped
 *   - multiplier x1..x5      +1 every 5 clean gates in a row
 *   - all hearts lost        the SAME stretch again, with 25 % more time, hearts refilled (never back to the menu);
 *                            after `MAX_RESTARTS` retries the run ends
 *   - stretch completed      +300 x stretch when flawless; +1 heart when its cleanliness is >= 90 %
 * The time per gate adapts after each gate (see pace.ts).
 */
import type { InstrumentId } from '../../model/instrument';
import { baseLimit, gatePerformance, nextLimit, restartLimit } from './pace';

export const MAX_HEARTS = 3;
export const WAVES = 3;
export const MAX_RESTARTS = 3;
export const PASS_POINTS = 100;
export const CLUMSY_POINTS = 50;
export const FLAWLESS_BONUS = 300;
export const MAX_MULTIPLIER = 5;
/** Seconds after a gate appears during which a wrong attempt is not punished (the previous note may still be ringing). */
export const WRONG_GRACE = 0.25;

export function comboMultiplier(combo: number): number {
  return Math.min(MAX_MULTIPLIER, 1 + Math.floor(Math.max(0, combo) / 5));
}

/** Speed factor: 1.25 for an instant pass down to 1.0 at the last moment (a clean pass always beats an unclean one). */
export function speedFactor(reaction: number, limit: number): number {
  return 1 + 0.25 * (1 - Math.min(1, Math.max(0, reaction / limit)));
}

export interface LiveGate {
  index: number;
  /** Time (context seconds) the countdown started and how long it lasts. */
  startedAt: number;
  limit: number;
  wrongs: number;
}

export interface PassResult {
  points: number;
  clean: boolean;
  reaction: number;
}

export interface WaveEnd {
  cleanliness: number;
  bonus: number;
  heartGained: boolean;
  over: boolean;
}

export interface WaveFail {
  over: boolean;
  limit: number;
}

export class CoheteRun {
  readonly level: number;
  readonly baseLimit: number;
  /** Seconds per gate right now. */
  limit: number;
  wave = 1;
  attempt = 1;
  restarts = 0;
  hearts = MAX_HEARTS;
  score = 0;
  combo = 0;
  bestCombo = 0;
  over = false;
  live: LiveGate | null = null;
  private recent: number[] = [];
  private passed = 0;
  private cleanPassed = 0;
  private crashes = 0;

  constructor(level: number, instrument: InstrumentId) {
    this.level = level;
    this.baseLimit = baseLimit(level, instrument);
    this.limit = this.baseLimit;
  }

  get multiplier(): number {
    return comboMultiplier(this.combo);
  }

  /** A gate appears; its countdown starts at `now + delay`. */
  spawn(index: number, now: number, delay = 0): LiveGate {
    this.live = { index, startedAt: now + delay, limit: this.limit, wrongs: 0 };
    return this.live;
  }

  /** Seconds left (can be above the limit during the start delay), or null with no gate. */
  remaining(now: number): number | null {
    const g = this.live;
    return g ? g.startedAt + g.limit - now : null;
  }

  expired(now: number): boolean {
    const r = this.remaining(now);
    return r !== null && r <= 0;
  }

  /** A wrong attempt: combo halved, no heart. Returns false when it was ignored (grace after the gate appeared). */
  wrong(now: number): boolean {
    const g = this.live;
    if (!g || this.over || now < g.startedAt + WRONG_GRACE) return false;
    g.wrongs++;
    this.combo = Math.floor(this.combo / 2);
    return true;
  }

  /** The technique was done. `clean` = no retries, no pick instead of a legato, bend within 15 cents. */
  pass(now: number, clean: boolean, reaction = Math.max(0, now - (this.live?.startedAt ?? now))): PassResult | null {
    const g = this.live;
    if (!g || this.over) return null;
    const isClean = clean && g.wrongs === 0;
    const points = isClean ? Math.round(PASS_POINTS * this.multiplier * speedFactor(reaction, g.limit)) : CLUMSY_POINTS * this.multiplier;
    if (isClean) {
      this.combo++;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.cleanPassed++;
    }
    this.score += points;
    this.passed++;
    this.finishGate(gatePerformance(reaction, g.limit, isClean, false));
    return { points, clean: isClean, reaction };
  }

  /** The gate reached the rocket. Returns true when that took the last heart (the stretch must be abandoned). */
  crash(): boolean {
    if (!this.live || this.over) return false;
    this.crashes++;
    this.combo = 0;
    this.hearts = Math.max(0, this.hearts - 1);
    this.finishGate(0);
    return this.hearts === 0;
  }

  private finishGate(perf: number): void {
    this.live = null;
    this.recent.push(perf);
    this.limit = nextLimit(this.limit, this.recent, this.baseLimit);
  }

  /** The stretch's exercise finished with hearts left. */
  completeWave(): WaveEnd {
    const total = this.passed + this.crashes;
    const cleanliness = total ? this.cleanPassed / total : 0;
    const flawless = total > 0 && this.cleanPassed === total;
    const bonus = flawless ? FLAWLESS_BONUS * this.wave : 0;
    this.score += bonus;
    const heartGained = cleanliness >= 0.9 && this.hearts < MAX_HEARTS;
    if (heartGained) this.hearts++;
    this.resetWave();
    if (this.wave >= WAVES) {
      this.over = true;
      return { cleanliness, bonus, heartGained, over: true };
    }
    this.wave++;
    this.attempt++;
    return { cleanliness, bonus, heartGained, over: false };
  }

  /** All hearts lost: same stretch again, slower (more time), hearts refilled. Over when the retries ran out. */
  failWave(): WaveFail {
    this.resetWave();
    this.combo = 0;
    if (this.restarts >= MAX_RESTARTS) {
      this.over = true;
      return { over: true, limit: this.limit };
    }
    this.restarts++;
    this.attempt++;
    this.hearts = MAX_HEARTS;
    this.limit = restartLimit(this.limit, this.baseLimit);
    this.recent = [];
    return { over: false, limit: this.limit };
  }

  private resetWave(): void {
    this.passed = this.cleanPassed = this.crashes = 0;
    this.live = null;
  }
}
