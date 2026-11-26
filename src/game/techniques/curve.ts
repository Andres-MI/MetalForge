/**
 * The pitch curve of the techniques games (Diana, Cohete): what the player has played, in cents above the note the
 * exercise starts on, and where the exercise wants it to go. Pure (no Phaser, no audio).
 */
import type { TechniqueKind } from '../../model/exercise';

export interface CurvePoint {
  /** Context seconds. */
  time: number;
  /** Cents above the reference note (negative = below). */
  cents: number;
}

/** Tolerance (cents) around a goal level: a bend is judged tighter than a landing on a fret. */
export const BEND_TOL = 25;
export const FRET_TOL = 35;

export class PitchCurve {
  readonly points: CurvePoint[] = [];

  /** `ref`: the MIDI note whose pitch is 0 cents; `maxAge`: seconds of history kept. */
  constructor(
    public ref: number,
    private readonly maxAge = 8,
  ) {}

  add(time: number, midi: number): void {
    this.points.push({ time, cents: (midi - this.ref) * 100 });
    const cut = time - this.maxAge;
    while (this.points.length > 1 && this.points[0].time < cut) this.points.shift();
  }

  clear(): void {
    this.points.length = 0;
  }

  get last(): CurvePoint | null {
    return this.points.length ? this.points[this.points.length - 1] : null;
  }

  /** The last `n` readings are all within `tol` cents of `level`. */
  holds(level: number, tol: number, n = 3): boolean {
    if (this.points.length < n) return false;
    return this.points.slice(-n).every((p) => Math.abs(p.cents - level) <= tol);
  }

  /** Some run of `n` readings since the last `clear` was within `tol` cents of `level`. */
  visited(level: number, tol: number, n = 3): boolean {
    let run = 0;
    for (const p of this.points) {
      run = Math.abs(p.cents - level) <= tol ? run + 1 : 0;
      if (run >= n) return true;
    }
    return false;
  }
}

/** Cents above the first note of each place the pitch has to be, in order of play (the first is always 0). */
export function goalLevels(kind: TechniqueKind): number[] {
  if (kind.technique === 'bend') {
    const up = (kind.semitones ?? 1) * 100;
    return kind.release ? [0, up, 0] : [0, up];
  }
  return kind.path.map((m) => (m - kind.path[0]) * 100);
}

export function goalTolerance(kind: TechniqueKind): number {
  return kind.technique === 'bend' ? BEND_TOL : FRET_TOL;
}

/** Vertical range (cents) a plot has to show for these goal levels: a margin of 1.5 semitones either side. */
export function plotRange(levels: number[]): { min: number; max: number } {
  return { min: Math.min(0, ...levels) - 150, max: Math.max(0, ...levels) + 150 };
}

/** How many goal levels, in order, the curve has been on since its last `clear` (0 when it has not even held the first). */
export function goalsReached(curve: PitchCurve, kind: TechniqueKind): number {
  const levels = goalLevels(kind);
  const tol = goalTolerance(kind);
  // In order: each level must be visited after the previous one was.
  let n = 0;
  let from = 0;
  for (const level of levels) {
    let run = 0;
    let found = -1;
    for (let i = from; i < curve.points.length; i++) {
      run = Math.abs(curve.points[i].cents - level) <= tol ? run + 1 : 0;
      if (run >= 3) {
        found = i;
        break;
      }
    }
    if (found < 0) break;
    n++;
    from = found;
  }
  return n;
}

/** Spanish hint after an attempt that did not work, from the reason the Judge gives. */
export function failureHint(reason: string | undefined): string {
  switch (reason) {
    case 'step':
      return 'Desliza el dedo, sin saltar';
    case 'target':
      return 'Llegaste a otra nota';
    case 'timeout':
      return 'No llegaste a tiempo';
    default:
      return '';
  }
}
