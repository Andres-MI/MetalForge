/**
 * The common currency of every game. A generator produces an Exercise; a game (sober "learn" mode or
 * arcade "practice" mode) only decides how to draw it and what is at stake. Scoring reads the same data.
 */
import type { FretPos, InstrumentId } from './instrument';

export type SkillId =
  | 'rhythm'
  | 'frets'
  | 'strings'
  | 'chords'
  | 'scales'
  | 'strumming'
  | 'techniques'
  | 'ear'
  | 'fretboard'
  | 'songs'; // a song converted from a file (src/songs): mixed targets, with a clock

/** What the player must produce for one target. */
export type TargetKind =
  | { type: 'attack' } // any sound, only timing matters (rhythm)
  | { type: 'note'; midi: number; pos?: FretPos } // one pitch; pos is the suggested fingering
  | { type: 'pitchClass'; pc: number } // any octave of a note name (fretboard games)
  | { type: 'chord'; name: string; midis: number[]; shape?: FretPos[] }
  | { type: 'anyOf'; midis: number[] } // free play inside a scale
  | TechniqueKind; // pluck a note and then move its pitch (slide, hammer-on, pull-off, bend)

/** How a note's pitch moves after the pluck. Hammer-on = legato up, pull-off = legato down, `legato` = a series of both. */
export type TechniqueName = 'slide' | 'hammer' | 'pull' | 'legato' | 'bend';

/**
 * `path` = MIDI notes in order: the first is plucked, the next ones are reached without plucking again (slide: gliding;
 * hammer/pull/legato: stepping). A bend has one note and `semitones` (1 or 2) above it; `release` asks to bring it back.
 * `pos` is the suggested fingering of the first note.
 */
export interface TechniqueKind {
  type: 'technique';
  technique: TechniqueName;
  path: number[];
  semitones?: number;
  release?: boolean;
  pos?: FretPos;
}

export interface Target {
  /** Stable id of the smallest thing we track mastery for, e.g. "frets:guitar:s0:f3" or "chords:Em>Am". */
  itemId: string;
  kind: TargetKind;
  /** Beat position for timed exercises; undefined when the player sets the pace. */
  beat?: number;
  /** Length in beats, for held notes. */
  beats?: number;
  /** Chord exercises: ordinal of the chord this target belongs to (a bass chord is 3-4 note targets, and a chord may repeat). */
  chord?: number;
  /** Ear exercises: ordinal of the phrase this note belongs to (the player repeats one phrase at a time). */
  phrase?: number;
}

export interface Exercise {
  id: string;
  skill: SkillId;
  instrument: InstrumentId;
  /** Timed exercises run against a clock at `bpm`; untimed ones wait for the player. */
  timed: boolean;
  bpm?: number;
  targets: Target[];
}

export type Judgement = 'hit' | 'early' | 'late' | 'wrong' | 'miss';

export interface TargetResult {
  itemId: string;
  judgement: Judgement;
  /** Seconds from the ideal moment (timed) or reaction time since the target appeared (untimed). */
  delta: number;
}
