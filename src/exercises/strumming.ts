/**
 * Strumming with chords (Compás / Concierto): a chord progression played with a strumming pattern, 4/4, one timed target per stroke.
 *
 * Guitar: the FIRST stroke of each chord segment is a `chord` target (the spectral check of the chord, as in Forja) and the
 * other strokes are `attack` targets (any sound, only the moment counts). Bass: every stroke is a `note` target, a pattern of
 * root / fifth / octave notes of the chord in the closed 1-5-8 shape (`bassNotes` of chords.ts); the game plays a synthesized
 * kick drum on beats 1 and 3 and the pattern has to lock with it (see `kickBeats` in game/strumming/pattern.ts).
 *
 * DOWN/UP IS NOT SCORED. Audio cannot tell a down stroke from an up one, so the arrows are only a visual guide: `strokeDirections`
 * alternates down/up over the finest subdivision of the bar (beats are down, the "and" is up). Only the moment of each stroke
 * and, on the first stroke of each chord, the chord itself are judged.
 *
 * A "segment" is one chord held for one or two beats' worth of strokes: a whole bar, or half a bar when the chord changes in
 * the middle of it (level 6+). Every segment starts with its chord target (so the chord is checked again each bar, also when
 * it does not change: levels 1 and 3 are about the pattern, not about the change).
 *
 * `length` = number of BARS (default 8). Levels (ONE new difficulty each; `levelLabel` has the same table):
 *  1 quarter notes on one chord (Em; E on bass)        2 two chords, one per bar (Em, Am)       3 steady eighths
 *  4 quarters and eighths: down, down-up pattern        5 rests inside the pattern               6 the chord changes mid-bar (7-9 keep half of the bars split)
 *  7 more open chords (pairs from the whole list)       8 syncopation                            9 sixteenths on the "e" and the "a"
 *  10 a four-chord progression (I-IV-V-I and friends), all the cells already known
 * Tempo changes per tier of three levels like rhythm (60/66/72/78), and levels 4, 7 and 10 (the tier starts) bring no new
 * rhythm cell, only a recombination, new chords or a longer progression.
 * SIXTEENTHS (level 9): the detector cannot separate two strums less than ~0.2 s apart (the first one still rings and the
 * second does not raise the energy enough: measured with the robot, every second stroke of a pair of sixteenths was lost on the
 * guitar), so level 9 puts strokes on the "e" and the "a" of the beat but never two sixteenths in a row: the smallest gap is half a beat
 * at every level from 3 on. The mid-bar change starts at the first stroke from beat 2 on.
 * Spacing rule: after the first stroke of a chord the next stroke comes at least half a beat later, so the verdict of the
 * spectral check (~0.23 s) is not disturbed by the next strum.
 *
 * itemIds: "strumming:Em" / "strumming:Em>Am" for the first stroke of a chord (the change into Am), and "strumming:beat",
 * "strumming:upbeat", "strumming:rests" (an off-beat stroke after a rest, level 5-7), "strumming:syncopation" (level 8+), "strumming:sixteenth" for the other strokes.
 */
import { INSTRUMENTS, midiAt } from '../model/instrument';
import type { Exercise, Target } from '../model/exercise';
import { BASS_PAIRS, bassNotes, chordShape, PAIRS } from './chords';
import { clampLevel, DEFAULT_LENGTH, exerciseId, makeRng, pick, type GenerateOptions } from './common';
import { rhythmBpm } from './rhythm';

type Pattern = readonly number[];

/** Stroke offsets (in beats) inside one 4/4 bar. */
export const PATTERNS = {
  q: [0, 1, 2, 3],
  e: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5],
  /** Down, down-up, down, down-up ("abajo, abajo-arriba"): quarters and eighths together. */
  ddu: [0, 1, 1.5, 2, 3, 3.5],
  /** DDU with a rest: one beat of the pattern is left empty. */
  duRest1: [0, 1, 1.5, 3, 3.5],
  duRest2: [0, 1, 1.5, 2, 3.5],
  qRest1: [0, 1, 3],
  qRest2: [0, 2, 3],
  /** Off-beat strokes without the beat before them. */
  sync1: [0, 1.5, 2, 3.5],
  sync2: [0, 1.5, 2.5, 3],
  sync3: [0, 0.5, 1.5, 2.5, 3.5],
  /** Strokes on the "e" and the "a" of the beat, never two sixteenths in a row (see the note on sixteenths in the header). */
  s16a: [0, 0.75, 1.5, 2, 2.75, 3.5],
  s16b: [0, 1, 1.75, 2.5, 3.25],
  s16c: [0, 0.5, 1.25, 2, 2.5, 3.25],
} as const satisfies Record<string, Pattern>;

const RESTS: Pattern[] = [PATTERNS.duRest1, PATTERNS.duRest2, PATTERNS.qRest1, PATTERNS.qRest2];
const SYNC: Pattern[] = [PATTERNS.sync1, PATTERNS.sync2, PATTERNS.sync3];
const SIXTEENTHS: Pattern[] = [PATTERNS.s16a, PATTERNS.s16b, PATTERNS.s16c];

interface Spec {
  /** Patterns of the newest difficulty (half of the bars, starting with the first) and every pattern allowed so far. */
  fresh: Pattern[];
  pool: Pattern[];
  /** Chord sequence: 'one' = a single chord, 'pair' = two chords alternating, 'free' = random chords of the pool, 'progression' = a 4-chord loop. */
  chords: 'one' | 'pair' | 'free' | 'progression';
  /** Probability that a bar holds two chords (the change happens at beat 2). 1 = every bar. */
  split: number;
}

const BASE = [PATTERNS.q, PATTERNS.e, PATTERNS.ddu];
const WITH_RESTS = [...BASE, ...RESTS];
const WITH_SYNC = [...WITH_RESTS, ...SYNC];
const ALL = [...WITH_SYNC, ...SIXTEENTHS];

const SPECS: Spec[] = [
  { fresh: [PATTERNS.q], pool: [PATTERNS.q], chords: 'one', split: 0 },
  { fresh: [PATTERNS.q], pool: [PATTERNS.q], chords: 'pair', split: 0 },
  { fresh: [PATTERNS.e], pool: [PATTERNS.e], chords: 'pair', split: 0 },
  { fresh: [PATTERNS.ddu], pool: BASE, chords: 'pair', split: 0 },
  { fresh: RESTS, pool: WITH_RESTS, chords: 'pair', split: 0 },
  { fresh: WITH_RESTS, pool: WITH_RESTS, chords: 'pair', split: 1 },
  { fresh: WITH_RESTS, pool: WITH_RESTS, chords: 'free', split: 0.5 },
  { fresh: SYNC, pool: WITH_SYNC, chords: 'free', split: 0.5 },
  { fresh: SIXTEENTHS, pool: ALL, chords: 'free', split: 0.5 },
  { fresh: ALL, pool: ALL, chords: 'progression', split: 0 },
];

/** Chords the guitar may use at each level group (all of them taught by the same level of Forja: Em Am | E A | D | G | C). */
const GUITAR_OPEN = ['Em', 'Am', 'E', 'A', 'D', 'G', 'C'];
const GUITAR_PROGRESSIONS: string[][] = [
  ['G', 'Em', 'C', 'D'],
  ['A', 'D', 'E', 'A'],
  ['Em', 'C', 'G', 'D'],
  ['D', 'G', 'A', 'D'],
];
const BASS_ROOTS = ['E', 'A', 'D', 'G', 'C'];
const BASS_PROGRESSIONS: string[][] = [
  ['A', 'D', 'E', 'A'],
  ['D', 'G', 'A', 'D'],
  ['G', 'C', 'D', 'G'],
  ['E', 'A', 'D', 'E'],
];

/** The pair a 'pair' level alternates, by seed, from the easiest changes. */
function pairFor(level: number, bass: boolean, r: () => number): [string, string] {
  if (level <= 3) return bass ? ['E', 'A'] : ['Em', 'Am'];
  return pick(r, bass ? BASS_PAIRS.slice(0, 2) : PAIRS.slice(0, 3));
}

/** Chord of each segment, `n` of them. Adjacent segments differ except on a single-chord level. */
function chordSequence(spec: Spec, level: number, bass: boolean, n: number, r: () => number): string[] {
  const seq: string[] = [];
  if (spec.chords === 'one') return Array.from({ length: n }, () => (bass ? 'E' : 'Em'));
  if (spec.chords === 'pair') {
    const two = pairFor(level, bass, r);
    return Array.from({ length: n }, (_, i) => two[i % 2]);
  }
  if (spec.chords === 'progression') {
    const loop = pick(r, bass ? BASS_PROGRESSIONS : GUITAR_PROGRESSIONS);
    return Array.from({ length: n }, (_, i) => loop[i % 4]);
  }
  const pool = bass ? BASS_ROOTS : GUITAR_OPEN;
  while (seq.length < n) {
    const prev = seq[seq.length - 1];
    seq.push(pick(r, pool.filter((c) => c !== prev)));
  }
  return seq;
}

/** Shortest distance (beats) between a chord's first stroke and the next stroke: the spectral check needs ~0.23 s alone. */
export const CHORD_CLEARANCE = 0.5;

/**
 * Rhythm item of a stroke that does not start a chord. An off-beat stroke whose beat is not played is a "syncopation" only in the
 * syncopated patterns (level 8+); in the patterns of the rests level (5) it is the stroke that comes after a silence: "rests".
 */
function strokeItem(offset: number, bar: readonly number[], rests: boolean): string {
  const frac = offset - Math.floor(offset);
  if (frac === 0) return 'beat';
  if (frac === 0.5) return bar.includes(Math.floor(offset)) ? 'upbeat' : rests ? 'rests' : 'syncopation';
  return 'sixteenth';
}

export function generateStrumming(opts: GenerateOptions): Exercise {
  const level = clampLevel(opts.level);
  const inst = INSTRUMENTS[opts.instrument];
  const bass = inst.id !== 'guitar';
  const spec = SPECS[level - 1];
  const r = makeRng(opts.seed, 9);
  const bars = Math.max(1, Math.round(opts.length ?? DEFAULT_LENGTH));

  // Which bars hold two chords, then the chord of each segment.
  const splits = Array.from({ length: bars }, (_, b) => (spec.split >= 1 ? true : spec.split <= 0 ? false : b > 0 && r() < spec.split));
  const segments = splits.reduce((n, s) => n + (s ? 2 : 1), 0);
  const seq = chordSequence(spec, level, bass, segments, r);

  const targets: Target[] = [];
  let segBase = 0; // index of the first segment of the bar
  let prevMidi = -1;
  for (let b = 0; b < bars; b++) {
    // Newest difficulty in every other bar, starting with the first.
    const pattern = b % 2 === 0 ? pick(r, spec.fresh) : pick(r, spec.pool);
    const strokes = [...pattern];
    const inBar = [...strokes];
    let seg = -1;
    let lastChordStroke = -Infinity;
    let k = 0; // stroke number inside the segment
    for (const off of strokes) {
      const beat = b * 4 + off;
      const starts = seg < 0 || (splits[b] && seg === 0 && off >= 2);
      if (!starts && off - lastChordStroke < CHORD_CLEARANCE) continue;
      if (starts) {
        seg++;
        k = 0;
        lastChordStroke = off;
      }
      const segIndex = segBase + seg;
      const name = seq[segIndex];
      const prev = segIndex > 0 ? seq[segIndex - 1] : '';
      const itemId = starts ? (prev && prev !== name ? `strumming:${prev}>${name}` : `strumming:${name}`) : `strumming:${strokeItem(off, inBar, RESTS.includes(pattern))}`;
      const t: Target = { itemId, kind: { type: 'attack' }, beat, chord: segIndex };
      if (!bass) {
        if (starts) {
          const shape = chordShape(name);
          t.kind = { type: 'chord', name, midis: shape.map((p) => midiAt(inst, p)), shape };
        }
      } else {
        // Notes of the closed shape: the chord starts on its root, then fifth, octave, fifth..., never the same pitch twice in a row.
        const notes = bassNotes(inst, name, 'near');
        const cycle = ['root', 'fifth', 'octave', 'fifth'] as const;
        let c = starts ? 0 : k % 4;
        let n = notes.find((x) => x.kind === cycle[c])!;
        if (n.midi === prevMidi) {
          c = (c + 1) % 4;
          n = notes.find((x) => x.kind === cycle[c])!;
        }
        t.kind = { type: 'note', midi: n.midi, pos: n.pos };
        prevMidi = n.midi;
      }
      targets.push(t);
      k++;
    }
    segBase += splits[b] ? 2 : 1;
  }

  return {
    id: exerciseId('strumming', inst.id, level, opts.seed),
    skill: 'strumming',
    instrument: inst.id,
    timed: true,
    bpm: rhythmBpm(level),
    targets,
  };
}
