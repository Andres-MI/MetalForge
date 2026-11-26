/**
 * Judging a technique target: one attempt = a pluck of the first note of the path and then the move. Pure state machine
 * the Judge feeds with what the detector reports; it knows nothing about time windows or about other targets.
 *
 * What counts, per technique (all of it from the detector's events, see detection/technique.ts):
 *  - slide: the pluck, then a `slide` event from the first note to the last. A `legato` jump to the goal is "a step": the
 *    player hammered where a glide was asked (reason 'step').
 *  - hammer / pull / legato: the pluck, then one `legato` event per step of the path, in order. A second pick instead of
 *    a legato is accepted and flagged `picked` (it costs cleanliness, not the target): a very soft pull-off can look like
 *    one to the detector (see docs/DISENO.md).
 *  - bend: the pluck, then the pitch (cents above where the string rested) must stay within `tolerance` of the goal for
 *    `hold` readings (BendFollower); with `release`, it must come back to the start the same way. `errorCents` is the
 *    median distance from the goal on arrival.
 */
import type { DetectorEvent } from '../detection/detector';
import { BendFollower } from '../detection/technique';
import type { TechniqueKind } from '../model/exercise';

export interface TechniqueAnalysis {
  /** The legato was played with new picks (accepted, not clean). */
  picked: boolean;
  /** Bends: median distance from the goal on arrival (cents; > 0 = sharp). */
  errorCents?: number;
  /** Bends: highest cents above the start reached so far. */
  peakCents?: number;
  /** Steps done / steps asked (legato kinds). */
  step?: number;
  steps?: number;
  /** Why an attempt failed. */
  reason?: 'pitch' | 'step' | 'target' | 'timeout';
  /** MIDI note heard that was not the one asked (wrong pluck or wrong landing). */
  heard?: number;
}

export type AttemptState = 'wait' | 'move' | 'done' | 'failed';

/** Cents of tolerance of a bend and how far off (cents) its error still counts as clean. */
export const BEND_TOLERANCE = 25;
export const BEND_CLEAN = 15;
/** Readings in a row (about 10 ms each) a bend has to stay on its goal. */
export const BEND_HOLD = 5;

export class TechniqueAttempt {
  state: AttemptState = 'wait';
  /** Time of the pluck that started the move. */
  pluckedAt = 0;
  private step = 0;
  private picked = false;
  private follower: BendFollower | null = null;
  private result: TechniqueAnalysis = { picked: false };

  constructor(readonly kind: TechniqueKind) {}

  get analysis(): TechniqueAnalysis {
    const a: TechniqueAnalysis = { ...this.result, picked: this.picked };
    const legato = this.kind.technique === 'hammer' || this.kind.technique === 'pull' || this.kind.technique === 'legato';
    if (legato) {
      a.step = this.step;
      a.steps = this.kind.path.length - 1;
    }
    if (this.follower) {
      a.peakCents = this.follower.peak;
      if (this.follower.error !== null) a.errorCents = this.follower.error;
    }
    return a;
  }

  /** Back to waiting for a pluck (a failed attempt: the player tries again). */
  reset(): void {
    this.state = 'wait';
    this.step = 0;
    this.picked = false;
    this.follower = null;
    this.result = { picked: false };
  }

  private fail(reason: NonNullable<TechniqueAnalysis['reason']>, heard?: number): 'failed' {
    this.state = 'failed';
    this.result = { picked: this.picked, reason, heard };
    return 'failed';
  }

  private begin(time: number): void {
    this.reset();
    this.state = 'move';
    this.pluckedAt = time;
    if (this.kind.technique === 'bend') {
      this.follower = new BendFollower({ cents: (this.kind.semitones ?? 1) * 100, release: this.kind.release, tolerance: BEND_TOLERANCE, hold: BEND_HOLD });
    }
  }

  /** A pitched attack (`note` event). Returns the new state. */
  note(time: number, midi: number): AttemptState {
    const k = this.kind;
    if (this.state === 'done') return this.state;
    if (this.state === 'move' && k.technique !== 'slide' && k.technique !== 'bend') {
      // A new attack in the middle of a legato: a pick instead of the technique.
      const want = k.path[this.step + 1];
      if (midi === want) {
        this.picked = true;
        this.step++;
        if (this.step >= k.path.length - 1) this.state = 'done';
        return this.state;
      }
    }
    // Any other attack starts over: right pitch = a new attempt, wrong pitch = failed.
    if (midi === k.path[0]) {
      this.begin(time);
      return this.state;
    }
    return this.fail('pitch', midi);
  }

  /** A legato in progress that a new pick at `midi` would continue (the pick counts instead of the technique). */
  acceptsPick(midi: number): boolean {
    const k = this.kind;
    return this.state === 'move' && k.technique !== 'slide' && k.technique !== 'bend' && k.path[this.step + 1] === midi;
  }

  /** `legato` event of the detector. */
  legato(e: Extract<DetectorEvent, { type: 'legato' }>): AttemptState {
    const k = this.kind;
    if (this.state !== 'move') return this.state;
    if (e.time < this.pluckedAt) return this.state;
    if (k.technique === 'slide') {
      // A jump where a glide was asked.
      return e.from === k.path[0] && e.to === k.path[1] ? this.fail('step', e.to) : this.state;
    }
    if (k.technique === 'bend') return this.state;
    const from = k.path[this.step];
    const to = k.path[this.step + 1];
    if (e.from !== from) return this.state;
    if (e.to !== to) return this.fail('target', e.to);
    this.step++;
    if (this.step >= k.path.length - 1) this.state = 'done';
    return this.state;
  }

  /** `slide` event of the detector (also a long glide that ends on the wrong fret). */
  slide(e: Extract<DetectorEvent, { type: 'slide' }>): AttemptState {
    const k = this.kind;
    if (this.state !== 'move' || k.technique !== 'slide' || e.time < this.pluckedAt) return this.state;
    if (e.from !== k.path[0]) return this.state;
    if (e.to === k.path[1]) {
      this.state = 'done';
      return this.state;
    }
    return this.fail('target', e.to);
  }

  /** `track` reading: only bends follow it. */
  track(e: Extract<DetectorEvent, { type: 'track' }>): AttemptState {
    if (this.state !== 'move' || !this.follower || e.time < this.pluckedAt) return this.state;
    this.follower.push({ time: e.time, midi: e.midi, clarity: e.clarity, span: e.span });
    if (this.follower.done) this.state = 'done';
    return this.state;
  }

  /** The bend counts as clean when it arrived within BEND_CLEAN cents. */
  get sloppy(): boolean {
    return this.follower?.error != null && Math.abs(this.follower.error) > BEND_CLEAN;
  }

  /** Time ran out (a deadline of the Judge or of the game): the failed attempt for the report. */
  timeout(): TechniqueAnalysis {
    this.result = { picked: this.picked, reason: 'timeout' };
    return { ...this.analysis, reason: 'timeout' };
  }
}
