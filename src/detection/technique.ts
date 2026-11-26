/**
 * Techniques (hammer-on, pull-off, slide, bend) from a continuous pitch track. Pure: no audio, no Web Audio.
 *
 * Input: `TrackReading`s, one every ~10 ms while a note rings (the Detector produces them from an adaptive window,
 * see `Detector.setTracking`). Pitch is in fractional MIDI notes (69 = A4 = 440 Hz), so cents are `100 * midi`.
 *
 * `TechniqueTracker` segments the track into PLATEAUS (the pitch rests) and TRANSITIONS between them:
 *  - legato: a transition of at least 0.6 semitones in which the pitch jumps with (almost) no intermediate readings.
 *    Hammer-on when it goes up, pull-off when it goes down. The energy does not jump, so no attack is reported.
 *  - slide: a transition with a run of intermediate readings (a glissando), lasting clearly longer than the analysis
 *    window. Bends with a plateau also come out as `slide` events (a bend of one tone and a slide of two frets are the
 *    same pitch curve: the detector hears the pitch, not the technique); judging a bend uses `BendFollower` instead,
 *    which works in cents on the raw readings and tolerates a slow bend.
 *
 * What it cannot tell apart (documented in docs/DISENO.md): a very fast slide (< ~60 ms) from a hammer-on, and a bend
 * from a slide of the same size.
 */

export interface TrackReading {
  /** Seconds (centre of the analysis window). */
  time: number;
  /** Fractional MIDI note. */
  midi: number;
  clarity: number;
  /** Length of the analysis window in seconds: a step inside it cannot be placed more exactly than this. */
  span: number;
}

export interface TechniqueParams {
  /** Readings within this many cents of the plateau median belong to it. */
  stay: number;
  /** A reading this far (cents) from where the plateau began ends it, however slowly it got there (slow slides). */
  drift: number;
  /** A transition must end this far (cents) from where it began. */
  minStep: number;
  /** Readings in a row that settle a plateau. */
  settle: number;
  /** Readings in a row that settle the end of a glide. */
  glideSettle: number;
  /** Max difference (cents) between the first and the last of those readings: a slow glide is not at rest. */
  settleSlope: number;
  /** Max spread (cents) of those readings. */
  settleSpread: number;
  /** An intermediate reading is at least this far (cents) from both plateaus. */
  between: number;
  /** Seconds without readings after which the note is considered gone. */
  lost: number;
  /** Seconds without readings inside a transition that count as an unseen glide. */
  gap: number;
  /** Longest transition (s) before it is declared settled where it is. */
  maxMove: number;
}

export const TECHNIQUE_PARAMS: TechniqueParams = {
  stay: 35,
  drift: 50,
  minStep: 60,
  settle: 4,
  glideSettle: 7,
  settleSpread: 24,
  settleSlope: 14,
  between: 40,
  lost: 0.8,
  gap: 0.09,
  maxMove: 1.5,
};

export type TechniqueEvent =
  | { type: 'legato'; time: number; emittedAt: number; from: number; to: number; cents: number }
  | { type: 'slide'; time: number; emittedAt: number; from: number; to: number; cents: number; duration: number };

function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y);
  return s[Math.floor(s.length / 2)];
}

interface Plateau {
  level: number; // cents
  /** Where the plateau began (median of its first readings): a slow glide is measured against it, not against its own median. */
  anchor: number;
  readings: TrackReading[];
}

export class TechniqueTracker {
  private readonly p: TechniqueParams;
  private plateau: Plateau | null = null;
  private move: { from: number; fromEnd: number; readings: TrackReading[]; unseen: number } | null = null;
  private last = -Infinity;

  constructor(params: Partial<TechniqueParams> = {}) {
    this.p = { ...TECHNIQUE_PARAMS, ...params };
  }

  /** A new note (attack): forget everything and start from its pitch. */
  reset(): void {
    this.plateau = null;
    this.move = null;
    this.last = -Infinity;
  }

  /** `now`: when the reading became known (for `emittedAt`). */
  push(r: TrackReading, now: number): TechniqueEvent[] {
    const p = this.p;
    const c = r.midi * 100;
    // A note that is not heard for a while (silence) is over; one that merely becomes unreadable (a long slide on a low
    // string) comes back at another pitch and is judged as a glide.
    if (r.time - this.last > p.lost) this.reset();
    this.last = r.time;

    if (!this.plateau) {
      this.plateau = { level: c, anchor: c, readings: [r] };
      return [];
    }
    if (!this.move) {
      const pl = this.plateau;
      if (Math.abs(c - pl.level) <= p.stay && Math.abs(c - pl.anchor) <= p.drift) {
        pl.readings.push(r);
        if (pl.readings.length > 8) pl.readings.shift();
        pl.level = median(pl.readings.map((x) => x.midi * 100));
        if (pl.readings.length === p.settle) pl.anchor = pl.level;
        return [];
      }
      // Left the plateau: a transition begins.
      const fromEnd = pl.readings[pl.readings.length - 1].time;
      this.move = { from: pl.level, fromEnd, readings: [r], unseen: Math.max(0, r.time - fromEnd - 0.03) };
      return [];
    }

    const mv = this.move;
    const prevT = mv.readings[mv.readings.length - 1].time;
    if (r.time - prevT > p.gap) mv.unseen += r.time - prevT;
    mv.readings.push(r);
    const tail = mv.readings.slice(-p.settle);
    if (tail.length === p.settle) {
      const cs = tail.map((x) => x.midi * 100);
      // At rest: little spread, and not still gliding (the first and last readings agree).
      if (Math.max(...cs) - Math.min(...cs) <= p.settleSpread && Math.abs(cs[cs.length - 1] - cs[0]) <= p.settleSlope) {
        // A glide settles only after a longer rest (a slow stretch in the middle of a slide is not its end).
        const level = median(cs);
        const lo = Math.min(mv.from, level);
        const hi = Math.max(mv.from, level);
        const mid = mv.readings.filter((x) => x.midi * 100 > lo + p.between && x.midi * 100 < hi - p.between).length;
        const longer = mv.readings.slice(-p.glideSettle).map((x) => x.midi * 100);
        const restOk = mid < 2 || (longer.length === p.glideSettle && Math.max(...longer) - Math.min(...longer) <= p.settleSpread + 6);
        if (restOk) return this.arrive(level, tail, now);
      }
    }
    if (r.time - mv.fromEnd > p.maxMove) {
      // Never settles (a very slow bend): take where it is now as the new rest.
      this.plateau = { level: c, anchor: c, readings: [r] };
      this.move = null;
    }
    return [];
  }

  private arrive(level: number, tail: TrackReading[], now: number): TechniqueEvent[] {
    const p = this.p;
    const mv = this.move!;
    this.move = null;
    this.plateau = { level, anchor: level, readings: [...tail] };
    const delta = level - mv.from;
    if (Math.abs(delta) < p.minStep) return []; // came back: vibrato or noise
    const arrivalStart = tail[0].time;
    const lo = Math.min(mv.from, level);
    const hi = Math.max(mv.from, level);
    const between = mv.readings.filter((x) => {
      const cc = x.midi * 100;
      return cc > lo + p.between && cc < hi - p.between;
    });
    const spanMax = Math.max(...mv.readings.map((x) => x.span));
    const duration = arrivalStart - mv.fromEnd;
    const time = (arrivalStart + mv.fromEnd) / 2;
    const from = Math.round(mv.from / 100);
    const to = Math.round(level / 100);
    // A step seen through a window of `span` seconds looks like a glide of about that length: a slide is clearly longer.
    const glide = (between.length >= 2 || mv.unseen > p.gap) && duration > spanMax + 0.03;
    if (glide) return [{ type: 'slide', time, emittedAt: now, from, to, cents: delta, duration }];
    return [{ type: 'legato', time, emittedAt: now, from, to, cents: delta }];
  }
}

// ---------------------------------------------------------------------------------------------------------------------

export interface BendOptions {
  /** Target in cents above the starting pitch (100 or 200). */
  cents: number;
  /** The pitch must come back to the start afterwards. */
  release?: boolean;
  /** Cents of tolerance around the target for the hold. */
  tolerance?: number;
  /** Readings in a row inside the tolerance that count as having reached it. */
  hold?: number;
}

export type BendState = 'waiting' | 'bent' | 'released';

/**
 * Follows one bend on the raw readings: starts from the pitch the string rested at after the pluck, waits for the
 * target (within `tolerance` cents for `hold` readings in a row), then, if asked, for the way back. `error` is the
 * median distance (cents) from the target of the last three readings of the hold.
 */
export class BendFollower {
  readonly opts: Required<BendOptions>;
  state: BendState = 'waiting';
  /** Cents of the starting pitch (median of the last readings at rest before the bend begins), null until known. */
  base: number | null = null;
  /** Highest cents above the base seen so far. */
  peak = 0;
  /** Median offset from the target of the hold, cents (null until reached). */
  error: number | null = null;
  /** Time of the first reading of the hold. */
  reachedAt: number | null = null;
  private start: number[] = [];
  private frozen = false;
  private run: { cents: number; time: number }[] = [];

  constructor(opts: BendOptions) {
    this.opts = { release: false, tolerance: 25, hold: 5, ...opts };
  }

  /** Feeds a reading; returns the state after it. */
  push(r: TrackReading): BendState {
    const c = r.midi * 100;
    if (this.base === null) {
      this.start.push(c);
      if (this.start.length >= 3) this.base = median(this.start);
      return this.state;
    }
    // The string rests a little sharp just after the pluck: the start is the median of the readings at rest, which keeps
    // being refined while the pitch stays within 12 cents of it (a bend that begins slowly leaves that band early).
    if (!this.frozen) {
      if (Math.abs(c - this.base) <= 12 && this.start.length < 10) {
        this.start.push(c);
        this.base = median(this.start);
      } else this.frozen = true;
    }
    const rel = c - this.base;
    this.peak = Math.max(this.peak, rel);
    const o = this.opts;
    const goal = this.state === 'waiting' ? o.cents : 0;
    if (Math.abs(rel - goal) <= o.tolerance) this.run.push({ cents: rel, time: r.time });
    else this.run = [];
    if (this.run.length >= o.hold) {
      if (this.state === 'waiting') {
        // The last readings of the hold: a bend that enters the zone from below is closest to where it settles there.
        this.error = median(this.run.slice(-3).map((x) => x.cents - o.cents));
        this.reachedAt = this.run[0].time;
        this.state = 'bent';
        this.run = [];
      } else if (this.state === 'bent' && o.release) {
        this.state = 'released';
        this.run = [];
      }
    }
    return this.state;
  }

  /** Nothing more to wait for. */
  get done(): boolean {
    return this.opts.release ? this.state === 'released' : this.state !== 'waiting';
  }
}
