/**
 * Reading a strumming Exercise (Compás / Concierto). Pure: no Phaser, no audio.
 *
 * Guitar strokes are `chord` targets (first stroke of a chord) and `attack` targets; bass strokes are `note` targets. Either way the
 * `chord` ordinal groups the strokes of one chord segment. Down/up is a drawing guide only: audio cannot tell them apart, so
 * nothing here (or anywhere) scores the direction.
 */
import type { Exercise } from '../../model/exercise';

export interface Stroke {
  /** Index in `exercise.targets`. */
  index: number;
  beat: number;
  /** Bar (0-based) and offset in beats inside it. */
  bar: number;
  offset: number;
  /** Guide arrow: beats are down, the "and" is up (alternating over the finest subdivision of the bar). Not scored. */
  dir: 'down' | 'up';
  /** First stroke of its chord segment: the one the chord (guitar) or the root (bass) is judged on. */
  first: boolean;
  /** Ordinal of the chord segment. */
  segment: number;
}

export interface Segment {
  segment: number;
  /** Chord name as in CHORDS ("Em", "A"); on a bass its root name. */
  name: string;
  /** Chord before it ('' for the first). */
  from: string;
  /** Index of its first target and how many strokes it has. */
  first: number;
  count: number;
  beat: number;
}

/** "strumming:Em" -> "Em"; "strumming:Em>Am" -> "Am". */
export function chordNameOf(itemId: string): string {
  const rest = itemId.replace(/^strumming:/, '');
  const i = rest.lastIndexOf('>');
  return i >= 0 ? rest.slice(i + 1) : rest;
}

export function changeFromOf(itemId: string): string {
  const rest = itemId.replace(/^strumming:/, '');
  const i = rest.lastIndexOf('>');
  return i >= 0 ? rest.slice(0, i) : '';
}

const barOf = (beat: number) => Math.floor(beat / 4 + 1e-9);

/** Every stroke of the exercise, with its bar, arrow and chord segment. */
export function strokesOf(ex: Exercise): Stroke[] {
  // A bar with sixteenths (offsets on a quarter of a beat) alternates over those; otherwise over eighths.
  const sixteenths = new Set<number>();
  for (const t of ex.targets) {
    const off = (t.beat ?? 0) - barOf(t.beat ?? 0) * 4;
    if (Math.abs(off * 2 - Math.round(off * 2)) > 1e-6) sixteenths.add(barOf(t.beat ?? 0));
  }
  const seen = new Set<number>();
  return ex.targets.map((t, index) => {
    const beat = t.beat ?? 0;
    const bar = barOf(beat);
    const offset = beat - bar * 4;
    const segment = t.chord ?? 0;
    const first = !seen.has(segment);
    seen.add(segment);
    const k = Math.round(offset / (sixteenths.has(bar) ? 0.25 : 0.5));
    return { index, beat, bar, offset, dir: k % 2 === 0 ? 'down' : 'up', first, segment };
  });
}

/** The chord segments in order. */
export function segmentsOf(ex: Exercise): Segment[] {
  const out: Segment[] = [];
  let prev = '';
  ex.targets.forEach((t, i) => {
    const seg = t.chord ?? 0;
    const last = out[out.length - 1];
    if (last && last.segment === seg) {
      last.count++;
      return;
    }
    const name = chordNameOf(t.itemId);
    out.push({ segment: seg, name, from: prev, first: i, count: 1, beat: t.beat ?? 0 });
    prev = name;
  });
  return out;
}

/** Number of bars the exercise spans. */
export function barsOf(ex: Exercise): number {
  const last = ex.targets.reduce((m, t) => Math.max(m, t.beat ?? 0), 0);
  return barOf(last) + 1;
}

/** Beats of the synthesized kick drum of the bass game: beats 1 and 3 of every bar (offsets 0 and 2). */
export function kickBeats(ex: Exercise): number[] {
  const out: number[] = [];
  for (let b = 0; b < barsOf(ex); b++) out.push(b * 4, b * 4 + 2);
  return out;
}

/** The segment a beat belongs to (the last one that started at or before it). */
export function segmentAt(segments: Segment[], beat: number): number {
  let s = 0;
  for (let i = 0; i < segments.length; i++) if (segments[i].beat <= beat + 1e-6) s = i;
  return s;
}
