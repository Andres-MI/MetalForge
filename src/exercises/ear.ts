/**
 * Ear (Eco / Contraseña): the game plays a short phrase with the plucked-string synth and the player repeats it. Pure and
 * deterministic by seed, like every generator. The exercise is untimed (the player sets the pace) and made of PHRASES:
 * every target is a `note` with `phrase` = ordinal of its phrase and `beats` = how long the game holds it when it plays it.
 * `bpm` is the tempo the phrase is PLAYED at (nothing is judged against it).
 *
 * The phrases live inside a scale (`SCALES` of scales.ts), in a low register (a bass is an octave and a half lower: it
 * plays A1, not A2) and never repeat a pitch twice in a row (the detector needs a new attack, and a repeated note teaches
 * nothing). The detector hears pitch, not string: a note has one suggested position (the lowest fret, deterministic by
 * pitch) and ANY position that sounds the same is accepted.
 *
 * Levels (each adds ONE thing):
 *  1 two notes: the tonic and another one        2 three notes, step by step (neighbour notes)
 *  3 four notes, step by step                    4 thirds (a jump over one note of the scale)
 *  5 the fifth and the octave (big leaps)        6 a rhythm (notes of different length)
 *  7 the whole pentatonic, two octaves           8 the major scale
 *  9 longer phrases (6 notes; 5 on a bass)       10 played faster (96 bpm)
 * Hint (`earHint`): levels 1-3 show the first note and the zone of the board, 4-5 only the first note, from 6 nothing.
 * Bass: its own table (`bassNotes`: one note fewer in the long phrases; the phrase is played at 1/1.2 of the tempo).
 */
import { INSTRUMENTS, positionsFor, type FretPos, type InstrumentId } from '../model/instrument';
import type { Exercise, Target } from '../model/exercise';
import { clampLevel, DEFAULT_LENGTH, exerciseId, makeRng, pick, pickInt, type GenerateOptions } from './common';
import { SCALES, type ScaleId } from './scales';

export type EarHint = 'zone' | 'first' | 'none';
type Motion = 'two' | 'steps' | 'thirds' | 'leaps' | 'free';

interface EarSpec {
  scale: ScaleId;
  octaves: 1 | 2;
  /** Highest index of the scale ladder (0 = tonic) the phrases use. */
  top: number;
  motion: Motion;
  notes: number;
  /** Notes of a phrase on a bass, when it differs. */
  bassNotes?: number;
  rhythm: boolean;
  bpm: number;
  hint: EarHint;
}

const SPECS: EarSpec[] = [
  { scale: 'pent-min', octaves: 1, top: 3, motion: 'two', notes: 2, rhythm: false, bpm: 60, hint: 'zone' },
  { scale: 'pent-min', octaves: 1, top: 3, motion: 'steps', notes: 3, rhythm: false, bpm: 60, hint: 'zone' },
  { scale: 'pent-min', octaves: 1, top: 4, motion: 'steps', notes: 4, rhythm: false, bpm: 60, hint: 'zone' },
  { scale: 'pent-min', octaves: 1, top: 4, motion: 'thirds', notes: 4, rhythm: false, bpm: 60, hint: 'first' },
  { scale: 'pent-min', octaves: 1, top: 5, motion: 'leaps', notes: 4, rhythm: false, bpm: 60, hint: 'first' },
  { scale: 'pent-min', octaves: 1, top: 5, motion: 'leaps', notes: 4, rhythm: true, bpm: 60, hint: 'none' },
  { scale: 'pent-min', octaves: 2, top: 10, motion: 'free', notes: 4, rhythm: true, bpm: 60, hint: 'none' },
  { scale: 'major', octaves: 1, top: 7, motion: 'free', notes: 4, rhythm: true, bpm: 60, hint: 'none' },
  { scale: 'major', octaves: 1, top: 7, motion: 'free', notes: 6, bassNotes: 5, rhythm: true, bpm: 60, hint: 'none' },
  { scale: 'major', octaves: 1, top: 7, motion: 'free', notes: 6, bassNotes: 5, rhythm: true, bpm: 96, hint: 'none' },
];

/** A bass is played at 1/1.2 of the tempo: low notes take longer to recognise by ear too. */
export const EAR_BASS_FACTOR = 1.2;
export const EAR_MIN_NOTES = 2;

export interface EarNote {
  /** Index in the scale ladder: 0 = tonic, then the scale degrees upwards. */
  idx: number;
  midi: number;
  /** Suggested position: the lowest fret that sounds it. */
  pos: FretPos;
}

export interface EarOptions extends GenerateOptions {
  /** Notes of every phrase (default: the level's). */
  notes?: number;
  /** Number of phrases (default: enough to reach `length` notes). */
  phrases?: number;
}

const isBass = (instrument: InstrumentId) => instrument !== 'guitar';
const specOf = (level: number) => SPECS[clampLevel(level) - 1];

/** MIDI note of the scale tonic: the low register of the instrument (A2 / C3 on a guitar, A1 / C2 on a bass). */
function tonicOf(instrument: InstrumentId, scale: ScaleId): number {
  const base = scale === 'pent-min' ? 45 : 48;
  return isBass(instrument) ? base - 12 : base;
}

/** The notes the phrases of a level draw from, lowest first (pitches are unique). */
export function earZone(instrument: InstrumentId, level: number): EarNote[] {
  const spec = specOf(level);
  const scale = SCALES[spec.scale];
  const tonic = tonicOf(instrument, spec.scale);
  const inst = INSTRUMENTS[instrument];
  const out: EarNote[] = [];
  let idx = 0;
  for (let o = 0; o < spec.octaves; o++) {
    for (const interval of scale.intervals) {
      out.push({ idx, midi: tonic + 12 * o + interval, pos: lowestPos(inst.id, tonic + 12 * o + interval) });
      idx++;
    }
  }
  out.push({ idx, midi: tonic + 12 * spec.octaves, pos: lowestPos(inst.id, tonic + 12 * spec.octaves) });
  return out.filter((n) => n.idx <= spec.top);
}

function lowestPos(instrument: InstrumentId, midi: number): FretPos {
  const ps = positionsFor(INSTRUMENTS[instrument], midi);
  if (!ps.length) throw new Error(`ear: ${midi} is not playable on ${instrument}`);
  return ps.reduce((best, p) => (p.fret < best.fret ? p : best));
}

export function earHint(level: number): EarHint {
  return specOf(level).hint;
}

/** Notes of one phrase of a level. */
export function earNotes(level: number, instrument: InstrumentId): number {
  const s = specOf(level);
  return isBass(instrument) ? s.bassNotes ?? s.notes : s.notes;
}

/** Tempo (bpm) the phrases of a level are played at. */
export function earBpm(level: number, instrument: InstrumentId): number {
  const s = specOf(level);
  return isBass(instrument) ? Math.round(s.bpm / EAR_BASS_FACTOR) : s.bpm;
}

/** Whether the phrases of a level have a rhythm (notes of different length). */
export function earRhythm(level: number): boolean {
  return specOf(level).rhythm;
}

// ---- phrase building (indices into the ladder) ----

/** `cur + delta`, bounced back inside 0..top when it would leave the pool. Never equals `cur`. */
function bounce(cur: number, delta: number, top: number): number {
  let next = cur + delta;
  if (next < 0 || next > top) next = cur - delta;
  if (next < 0 || next > top) next = cur + (cur === 0 ? 1 : -1);
  return next;
}

function walk(r: () => number, n: number, top: number, start: number, size: (i: number) => number): number[] {
  const seq = [start];
  for (let i = 1; i < n; i++) seq.push(bounce(seq[i - 1], (r() < 0.5 ? 1 : -1) * size(i), top));
  return seq;
}

function buildPhrase(r: () => number, motion: Motion, n: number, top: number): number[] {
  switch (motion) {
    case 'two': {
      if (n > 2) return walk(r, n, top, 0, () => 1);
      const other = 1 + pickInt(r, top);
      return r() < 0.5 ? [0, other] : [other, 0];
    }
    case 'steps':
      return walk(r, n, top, pickInt(r, top + 1), () => 1);
    case 'thirds': {
      for (let tries = 0; ; tries++) {
        const seq = walk(r, n, top, pickInt(r, top + 1), () => (r() < 0.6 ? 2 : 1));
        if (seq.some((v, i) => i > 0 && Math.abs(v - seq[i - 1]) === 2) || tries > 20) return seq;
      }
    }
    case 'leaps': {
      const anchors = [...new Set([0, 3, top])];
      for (let tries = 0; ; tries++) {
        const seq = [pick(r, anchors)];
        for (let i = 1; i < n; i++) {
          const cur = seq[i - 1];
          const far = anchors.filter((a) => Math.abs(a - cur) >= 3);
          if (far.length && r() < 0.5) seq.push(pick(r, far));
          else seq.push(bounce(cur, (r() < 0.5 ? 1 : -1) * (r() < 0.5 ? 1 : 2), top));
        }
        if (seq.some((v, i) => i > 0 && Math.abs(v - seq[i - 1]) >= 3) || tries > 30) return seq;
      }
    }
    case 'free': {
      const seq = [pickInt(r, top + 1)];
      for (let i = 1; i < n; i++) {
        const cur = seq[i - 1];
        const options: number[] = [];
        for (let k = Math.max(0, cur - 5); k <= Math.min(top, cur + 5); k++) if (k !== cur) options.push(k);
        seq.push(pick(r, options));
      }
      return seq;
    }
  }
}

/** Lengths in beats: all equal when there is no rhythm; else a mix that always has at least two different values. */
function durations(r: () => number, n: number, rhythm: boolean): number[] {
  if (!rhythm) return Array.from({ length: n }, () => 1);
  const choices = [0.5, 1, 1, 1.5, 2];
  const d = Array.from({ length: n }, () => pick(r, choices));
  if (new Set(d).size < 2) d[0] = d[0] === 0.5 ? 1.5 : 0.5;
  return d;
}

export function generateEar(opts: EarOptions): Exercise {
  const level = clampLevel(opts.level);
  const spec = specOf(level);
  const zone = earZone(opts.instrument, level);
  const byIdx = new Map(zone.map((z) => [z.idx, z]));
  const n = Math.max(EAR_MIN_NOTES, opts.notes ?? earNotes(level, opts.instrument));
  const phrases = Math.max(1, opts.phrases ?? Math.ceil((opts.length ?? DEFAULT_LENGTH) / n));
  const r = makeRng(opts.seed, 71);
  const prefix = `ear:${spec.scale}`;

  const targets: Target[] = [];
  let previous = '';
  for (let p = 0; p < phrases; p++) {
    let seq = buildPhrase(r, spec.motion, n, spec.top);
    for (let tries = 0; tries < 8 && seq.join() === previous && spec.top > 1; tries++) seq = buildPhrase(r, spec.motion, n, spec.top);
    previous = seq.join();
    const beats = durations(r, n, spec.rhythm);
    seq.forEach((idx, i) => {
      const note = byIdx.get(idx)!;
      targets.push({ itemId: `${prefix}:m${note.midi}`, kind: { type: 'note', midi: note.midi, pos: note.pos }, beats: beats[i], phrase: p });
    });
  }
  return {
    id: exerciseId('ear', opts.instrument, level, opts.seed),
    skill: 'ear',
    instrument: opts.instrument,
    timed: false,
    bpm: earBpm(level, opts.instrument),
    targets,
  };
}

/** One phrase of an ear exercise, ready to be played and followed: its notes and where they sit in `exercise.targets`. */
export interface EarPhrase {
  notes: { index: number; midi: number; beats: number; pos?: FretPos }[];
}

/** The phrases of an ear exercise in order (targets without `phrase` all belong to the first one). */
export function earPhrases(exercise: Exercise): EarPhrase[] {
  const out: EarPhrase[] = [];
  exercise.targets.forEach((t, index) => {
    if (t.kind.type !== 'note') return;
    const p = t.phrase ?? 0;
    (out[p] ??= { notes: [] }).notes.push({ index, midi: t.kind.midi, beats: t.beats ?? 1, pos: t.kind.pos });
  });
  return out.filter(Boolean);
}
