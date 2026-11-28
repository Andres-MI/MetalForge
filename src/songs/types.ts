/**
 * The plain data every song module shares. `read.ts` (the only place that reads an alphaTab `Score`) fills it; `convert.ts`
 * turns it into an `Exercise`. Nothing here depends on alphaTab, so converting is pure and tested without a browser.
 *
 * Time: seconds at 100 % speed, counted from the first beat of the song, with repeats UNROLLED the way the synthesizer plays
 * them (a bar inside a repeat appears once per pass; `SongBar.index` is its place in that playback order, `scoreIndex` its
 * place in the score).
 */

export type SlideKind = 'none' | 'shift' | 'legato' | 'out';

export interface SongNote {
  /** Id of the note in the score (stable between passes of a repeat); links like `hammerTo` point at it. */
  id: number;
  /** 1 = the lowest-pitched string of the track. */
  string: number;
  /** Fret as written (the capo is NOT added). */
  fret: number;
  /** Sounding MIDI pitch (tuning + capo + fret; harmonics at their real pitch). */
  midi: number;
  /** Tie destination: the string keeps ringing, nothing to pluck. */
  tie: boolean;
  dead: boolean;
  ghost: boolean;
  /** Hammer-on / pull-off: id of the note it goes to without a new pluck. */
  hammerTo?: number;
  slide: SlideKind;
  /** Slide with a destination note (shift or legato slide): id of that note. */
  slideTo?: number;
  /** Bend points: position inside the note 0..1 and height in semitones above the written note. */
  bend?: { at: number; semis: number }[];
}

export interface SongBeat {
  /** Playback bar (SongBar.index) the beat is in. */
  bar: number;
  /** Seconds from the start of the song, at 100 % speed. */
  sec: number;
  /** Duration in seconds at 100 % speed. */
  dur: number;
  /** Only the sounding notes: a rest has none. */
  notes: SongNote[];
  /** Name of the chord the file gives to this beat, if any. */
  chord?: string;
  /** Grace note (an ornament: it is not a target). */
  grace: boolean;
}

export interface SongBar {
  /** Place in playback order (0-based). */
  index: number;
  /** Index of the bar in the score (repeats make several `index` share one `scoreIndex`). */
  scoreIndex: number;
  startSec: number;
  endSec: number;
  /** The same bar in MIDI ticks of the synthesizer's file (960 per quarter note): what a playback range is made of. */
  startTick: number;
  endTick: number;
  /** Tempo at the start of the bar (quarter-note bpm). */
  tempo: number;
  num: number;
  den: number;
  /** Marker or section text the file puts on this bar. */
  section: string | null;
}

export type TrackKind = 'guitar' | 'bass' | 'other';

export interface SongTrack {
  index: number;
  name: string;
  /** General MIDI program. */
  program: number;
  /** MIDI channels the synthesizer uses for this track (to mute it). */
  channels: number[];
  percussion: boolean;
  /** Fretted instrument with a tuning (what a track must be to be offered). */
  stringed: boolean;
  /** Open strings, LOWEST-pitched first (the same order as `Instrument.openStrings`), without the capo. */
  tuning: number[];
  capo: number;
  kind: TrackKind;
  /** Sounding notes (not tied, not dead) in the whole song. */
  notes: number;
}

export interface SongData {
  /** Short hash of the file bytes: identifies the song in the library and in the mastery item ids. */
  id: string;
  title: string;
  artist: string;
  bars: SongBar[];
  tracks: SongTrack[];
  /** Beats per track (indexed like `tracks`), in time order. */
  beats: SongBeat[][];
  /** Tempo changes in seconds: tempo from `sec` on (quarter-note bpm). Always starts at 0. */
  tempos: { sec: number; bpm: number }[];
  /** Total length in seconds at 100 % speed. */
  seconds: number;
  /** Ticks the synthesizer shifts the whole file by (grace notes before the first beat); added to a tick range. */
  tickShift: number;
}

/** A named run of bars the player can pick and loop. `to` is exclusive. */
export interface SongSection {
  index: number;
  name: string;
  from: number;
  to: number;
  /** True when the file did not name it (blocks of 4 or 8 bars). */
  automatic: boolean;
}
