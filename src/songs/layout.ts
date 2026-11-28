/**
 * Geometry of the note view of a song (pure, so it is tested without Phaser). The canvas is 320x180; the lane is a tablature turned
 * into a game: one horizontal line per string (highest at the top, like a tab), notes arriving from the right to the hit line.
 * Time scrolls at a fixed number of pixels per REAL second, so a slower speed spreads the notes out instead of squeezing them.
 */
import type { TechniqueName } from '../model/exercise';
import type { PlanNote } from './convert';

export const VIEW = {
  hitX: 56,
  left: 22,
  right: 312,
  pxPerSec: 92,
  laneTop: 38,
  laneH: 72,
} as const;

/** Y of the centre of each string line, index 0 = the lowest-pitched string (at the bottom of the lane). */
export function stringRows(count: number, top: number = VIEW.laneTop, height: number = VIEW.laneH): number[] {
  const gap = Math.floor(height / count);
  return Array.from({ length: count }, (_, i) => top + gap * (count - 1 - i) + Math.floor(gap / 2));
}

/** Pixels per beat of the exercise (beats run at `bpm`, the lane at `pxPerSec`). */
export const pxPerBeat = (bpm: number, pxPerSec: number = VIEW.pxPerSec): number => (pxPerSec * 60) / bpm;

export const xOfBeat = (beat: number, now: number, bpm: number): number => Math.round(VIEW.hitX + (beat - now) * pxPerBeat(bpm));

/** Width of the box of a fret number: one digit 9 px, two digits 13 px. */
export const noteBoxWidth = (fret: number): number => (fret >= 10 ? 13 : 9);

/** Indices of the notes (sorted by beat) whose x can be on screen: [first, last). */
export function visibleNotes(notes: { beat: number }[], now: number, bpm: number, margin = 16): [number, number] {
  const ppb = pxPerBeat(bpm);
  const lo = now - (VIEW.hitX - VIEW.left + margin) / ppb;
  const hi = now + (VIEW.right - VIEW.hitX + margin) / ppb;
  let a = 0;
  let b = notes.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (notes[m].beat < lo) a = m + 1;
    else b = m;
  }
  let e = a;
  while (e < notes.length && notes[e].beat <= hi) e++;
  return [a, e];
}

/** Index in `bars` (by start beat) of the bar that contains `beat`, clamped to the first and the last. */
export function barAt(bars: { startBeat: number }[], beat: number): number {
  let lo = 0;
  let hi = bars.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (bars[mid].startBeat <= beat + 1e-9) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The little mark drawn beside a technique note: h = hammer-on, p = pull-off, / or \ = slide up or down, b = bend. */
export function techniqueMark(n: Pick<PlanNote, 'technique' | 'midis'>): string {
  const t: TechniqueName | undefined = n.technique;
  if (t === 'hammer') return 'h';
  if (t === 'pull') return 'p';
  if (t === 'legato') return 'h/p';
  if (t === 'slide') return (n.midis[1] ?? 0) >= (n.midis[0] ?? 0) ? '/' : '\\';
  if (t === 'bend') return 'b';
  return '';
}
