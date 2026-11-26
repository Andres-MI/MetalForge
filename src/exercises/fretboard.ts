/**
 * Note names on the fretboard (Cartógrafo / Código). Spanish names (Do Re Mi Fa Sol La Si).
 *
 * Levels (each adds ONE difficulty):
 *  1  natural notes on the lowest string, frets 0-5       2  ... up to fret 12
 *  3  + the second string                                  4  + the highest string
 *  5  every string of the instrument (the string is asked each time)
 *  6  no string: any octave of the name is right           7  + sharps (C#, D#...)
 *  8  flats instead of sharps (Db is the same pitch as C#) 9  an exact octave (Sol3), on any string
 *  10 the same, on a tempo (a note every 4 beats)
 *
 * Target kinds: asking "Sol on the A string" is a `note` with the exact pitch of that position (+ `pos`, which only the
 * UI uses): any position that sounds the same is accepted, the detector never has to tell strings apart. Without a
 * string the target is a `pitchClass` (any octave). The exact-octave levels are `note` without `pos`.
 *
 * What a target asks is in its `itemId`: `fretboard:<letter>@s<string>` | `@any` | `@o<octave>` (letter in English
 * notation with # or b: stable ids). `fretboardAsk` reads it back.
 */
import { INSTRUMENTS, midiAt, type FretPos, type Instrument, type InstrumentId } from '../model/instrument';
import type { Exercise, Target } from '../model/exercise';
import { clampLevel, DEFAULT_LENGTH, exerciseId, makeRng, pick, shuffle, type GenerateOptions } from './common';

export type Accidental = 'natural' | 'sharp' | 'flat';

const NATURAL_PCS = [0, 2, 4, 5, 7, 9, 11];
const SHARP_PCS = [1, 3, 6, 8, 10];
const LETTERS_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const LETTERS_FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const NAMES_SHARP = ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
const NAMES_FLAT = ['Do', 'Reb', 'Re', 'Mib', 'Mi', 'Fa', 'Solb', 'Sol', 'Lab', 'La', 'Sib', 'Si'];

export const isNaturalPc = (pc: number): boolean => NATURAL_PCS.includes(((pc % 12) + 12) % 12);

/** Spanish name of a pitch class, spelled with sharps or flats (naturals are the same). */
export function pcName(pc: number, spelling: 'sharp' | 'flat' = 'sharp'): string {
  const p = ((pc % 12) + 12) % 12;
  return (spelling === 'flat' ? NAMES_FLAT : NAMES_SHARP)[p];
}

/** English letter + accidental ("C#", "Bb"), as used in itemIds. */
export function pcLetter(pc: number, spelling: 'sharp' | 'flat' = 'sharp'): string {
  const p = ((pc % 12) + 12) % 12;
  return (spelling === 'flat' ? LETTERS_FLAT : LETTERS_SHARP)[p];
}

/** Octave number of a MIDI note in scientific notation (E2 is the low string of a guitar). */
export const octaveOf = (midi: number): number => Math.floor(midi / 12) - 1;

type Reach = 'low1' | 'low2' | 'low2top' | 'all';
type Ask = 'string' | 'any' | 'octave';

interface Spec {
  reach: Reach;
  maxFret: number;
  /** natural = only white keys; sharp = + sharps; flat = + flats; mixed = + either spelling. */
  notes: Accidental | 'mixed';
  ask: Ask;
  timed?: boolean;
}

const SPECS: Spec[] = [
  { reach: 'low1', maxFret: 5, notes: 'natural', ask: 'string' },
  { reach: 'low1', maxFret: 12, notes: 'natural', ask: 'string' },
  { reach: 'low2', maxFret: 12, notes: 'natural', ask: 'string' },
  { reach: 'low2top', maxFret: 12, notes: 'natural', ask: 'string' },
  { reach: 'all', maxFret: 12, notes: 'natural', ask: 'string' },
  { reach: 'all', maxFret: 12, notes: 'natural', ask: 'any' },
  { reach: 'all', maxFret: 12, notes: 'sharp', ask: 'any' },
  { reach: 'all', maxFret: 12, notes: 'flat', ask: 'any' },
  { reach: 'all', maxFret: 12, notes: 'mixed', ask: 'octave' },
  { reach: 'all', maxFret: 12, notes: 'mixed', ask: 'octave', timed: true },
];

/** Tempo of the timed level and spacing between notes (beats). */
export const FRETBOARD_BPM = 56;
export const FRETBOARD_SPACING = 4;

function stringsOf(inst: Instrument, reach: Reach): number[] {
  const n = inst.openStrings.length;
  switch (reach) {
    case 'low1':
      return [0];
    case 'low2':
      return [0, 1];
    case 'low2top':
      return [0, 1, n - 1];
    case 'all':
      return inst.openStrings.map((_, i) => i);
  }
}

/** The part of the neck a level covers (the strings it uses, frets 0..max): what the map of Cartógrafo shows. */
export function fretboardZone(instrument: InstrumentId, level: number): FretPos[] {
  const inst = INSTRUMENTS[instrument];
  const spec = SPECS[clampLevel(level) - 1];
  const zone: FretPos[] = [];
  for (const string of stringsOf(inst, spec.reach)) for (let fret = 0; fret <= Math.min(spec.maxFret, inst.frets); fret++) zone.push({ string, fret });
  return zone;
}

/** Highest fret a level covers. */
export function fretboardMaxFret(level: number): number {
  return SPECS[clampLevel(level) - 1].maxFret;
}

export function fretboardAsksString(level: number): boolean {
  return SPECS[clampLevel(level) - 1].ask === 'string';
}

/** What a fretboard target asks, read from its itemId. */
export interface FretboardAsk {
  /** "C#", "Bb": notation used in the id. */
  letter: string;
  pc: number;
  accidental: Accidental;
  /** Spanish name as it must be shown: "Do#", "Sib". */
  name: string;
  /** Asked string (index, 0 = lowest), or null when any string is right. */
  string: number | null;
  /** Asked octave (scientific), or null when any octave is right. */
  octave: number | null;
}

const BASE_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

export function fretboardAsk(target: Pick<Target, 'itemId'>): FretboardAsk {
  const m = /^fretboard:([A-G])([#b]?)@(s(\d+)|any|o(-?\d+))$/.exec(target.itemId);
  if (!m) throw new Error(`Not a fretboard itemId: ${target.itemId}`);
  const accidental: Accidental = m[2] === '#' ? 'sharp' : m[2] === 'b' ? 'flat' : 'natural';
  const pc = (BASE_PC[m[1]] + (accidental === 'sharp' ? 1 : accidental === 'flat' ? -1 : 0) + 12) % 12;
  return {
    letter: m[1] + m[2],
    pc,
    accidental,
    name: pcName(pc, accidental === 'flat' ? 'flat' : 'sharp'),
    string: m[4] !== undefined ? Number(m[4]) : null,
    octave: m[5] !== undefined ? Number(m[5]) : null,
  };
}

/** Name of a string as players say it: "Mi grave" / "Mi aguda" on a guitar (two Mi), else the note of the open string. */
export function stringName(instrument: InstrumentId, string: number): string {
  const inst = INSTRUMENTS[instrument];
  const open = inst.openStrings[string];
  const same = inst.openStrings.filter((m) => m % 12 === open % 12).length > 1;
  const base = pcName(open);
  return same ? `${base} ${string === 0 ? 'grave' : 'aguda'}` : base;
}

/** Positions a target is about (the cells Cartógrafo reveals): the asked cell, or every cell of the pitch / pitch class in the zone. */
export function askedPositions(instrument: InstrumentId, target: Target, level: number): FretPos[] {
  const inst = INSTRUMENTS[instrument];
  const maxFret = fretboardMaxFret(level);
  const k = target.kind;
  if (k.type === 'note') {
    if (k.pos) return [k.pos];
    return inst.openStrings.flatMap((open, string) => (k.midi - open >= 0 && k.midi - open <= maxFret ? [{ string, fret: k.midi - open }] : []));
  }
  if (k.type === 'pitchClass') {
    const out: FretPos[] = [];
    for (const string of stringsOf(inst, SPECS[clampLevel(level) - 1].reach)) {
      for (let fret = 0; fret <= Math.min(maxFret, inst.frets); fret++) if (midiAt(inst, { string, fret }) % 12 === k.pc) out.push({ string, fret });
    }
    return out;
  }
  return [];
}

export function generateFretboard(opts: GenerateOptions): Exercise {
  const level = clampLevel(opts.level);
  const inst = INSTRUMENTS[opts.instrument];
  const spec = SPECS[level - 1];
  const r = makeRng(opts.seed, 9);
  const length = opts.length ?? DEFAULT_LENGTH;
  const strings = stringsOf(inst, spec.reach);
  const maxFret = Math.min(spec.maxFret, inst.frets);
  const targets: Target[] = [];

  const accidentalMix = spec.notes !== 'natural';
  const spell = (): 'sharp' | 'flat' => (spec.notes === 'flat' ? 'flat' : spec.notes === 'sharp' ? 'sharp' : r() < 0.5 ? 'sharp' : 'flat');
  const letterFor = (pc: number): string => pcLetter(pc, isNaturalPc(pc) ? 'sharp' : spell());

  // The sequence of names: with accidentals, every other question is one (so the new thing of the level shows from the start).
  const namePool = (naturals: boolean): number[] => shuffle(r, naturals ? NATURAL_PCS : SHARP_PCS);
  let naturals: number[] = [];
  let accidentals: number[] = [];
  let lastPc = -1;
  const nextPc = (i: number): number => {
    const wantAccidental = accidentalMix && i % 2 === 0;
    let pool = wantAccidental ? accidentals : naturals;
    if (!pool.length) pool = wantAccidental ? (accidentals = namePool(false)) : (naturals = namePool(true));
    let pc = pool.shift()!;
    if (pc === lastPc && pool.length) {
      const other = pool.shift()!;
      pool.push(pc);
      pc = other;
    }
    return pc;
  };

  const used = new Set<number>();
  let order: number[] = [];
  let lastKey = '';

  for (let i = 0; i < length; i++) {
    if (spec.ask === 'string') {
      // Strings in turn (shuffled each round), so the string a level adds is always asked.
      if (!order.length) order = shuffle(r, strings);
      const string = order.shift()!;
      const open = inst.openStrings[string];
      const options: FretPos[] = [];
      for (let fret = 0; fret <= maxFret; fret++) if (isNaturalPc(open + fret)) options.push({ string, fret });
      const fresh = options.filter((p) => !used.has(midiAt(inst, p)) && `${p.string}:${p.fret}` !== lastKey);
      const notLast = options.filter((p) => `${p.string}:${p.fret}` !== lastKey);
      const p = pick(r, fresh.length ? fresh : notLast.length ? notLast : options);
      used.add(midiAt(inst, p));
      lastKey = `${p.string}:${p.fret}`;
      const midi = midiAt(inst, p);
      targets.push({ itemId: `fretboard:${pcLetter(midi, 'sharp')}@s${string}`, kind: { type: 'note', midi, pos: p } });
    } else if (spec.ask === 'any') {
      const pc = nextPc(i);
      lastPc = pc;
      targets.push({ itemId: `fretboard:${letterFor(pc)}@any`, kind: { type: 'pitchClass', pc } });
    } else {
      // An exact pitch of the neck: every pitch reachable inside the zone, with the name drawn like the 'any' levels.
      const pc = nextPc(i);
      lastPc = pc;
      const pitches = new Set<number>();
      for (const string of strings) for (let fret = 0; fret <= maxFret; fret++) if (midiAt(inst, { string, fret }) % 12 === pc) pitches.add(midiAt(inst, { string, fret }));
      const all = [...pitches].sort((a, b) => a - b);
      const fresh = all.filter((m) => !used.has(m));
      const midi = pick(r, fresh.length ? fresh : all);
      used.add(midi);
      targets.push({ itemId: `fretboard:${letterFor(pc)}@o${octaveOf(midi)}`, kind: { type: 'note', midi } });
    }
  }

  if (spec.timed) targets.forEach((t, i) => (t.beat = i * FRETBOARD_SPACING));
  return {
    id: exerciseId('fretboard', inst.id, level, opts.seed),
    skill: 'fretboard',
    instrument: inst.id,
    timed: !!spec.timed,
    ...(spec.timed ? { bpm: FRETBOARD_BPM } : {}),
    targets,
  };
}
