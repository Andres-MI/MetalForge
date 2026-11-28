/**
 * Song -> Exercise. Pure (no alphaTab, no browser): it works on the `SongData` that `read.ts` flattens.
 *
 * TIME. The exercise is timed. Its `beat` axis is "beats at the tempo the range starts with" (`bpm0`, quarter notes): a target at
 * `sec` seconds (100 % speed, from the start of the range) sits at `beat = sec * bpm0 / 60`, and `exercise.bpm = bpm0 * speed`.
 * So the Judge's `startTime + beat * 60 / bpm` is the real time of the note at that speed even when the file changes tempo (a bar
 * after a tempo change simply has other beat widths), and the clock, the count-in and the metronome keep their one constant tempo.
 * Repeats are unrolled like the synthesizer plays them. A range of bars (`fromBar..toBar`, playback bars) starts at beat 0.
 *
 * WHAT BECOMES A TARGET (per time position, after the player's instrument is considered):
 *  - one sounding note -> `note` (the sounding pitch: tuning + capo + fret); several at once -> `chord` (spectral check; on a bass
 *    only the lowest note is kept: the bass games play chords as one note at a time);
 *  - a tie destination is NOT a new target (the string keeps ringing); rests are not targets;
 *  - DEAD (muted) notes are ignored: they have no pitch, only a thud the detector may or may not report, and a wrong attack would
 *    be a stray. GHOST notes are ordinary notes (they are played, only softer). Grace notes are ornaments and are skipped;
 *  - hammer-on / pull-off chains -> `technique` hammer | pull | legato (path = the pitches, only the first is plucked); shift and
 *    legato slides to a note -> `technique` slide [from, to]; a bend that starts at rest and reaches one or two semitones (one on a
 *    bass) -> `technique` bend, with `release` when it comes back. Anything else that moves the pitch (pre-bends, bigger bends,
 *    slides in/out of nowhere, vibrato) is just the note. `techniques: false` plays the destinations as picked notes.
 *  - a note the player's instrument cannot sound (below the lowest string, above the last fret) is IMPOSSIBLE: it stays in the plan
 *    (the view draws it grey) but it is not a target, so it never counts. The warnings say how many.
 *
 * ITEM IDS: `song:<hash>t<track>:m<bar>:n<k>`: the song, the track, the playback bar (1-based) and the ordinal of the target in the bar.
 * They do not depend on the speed or the range, so the mastery of a bar carries over.
 */
import type { Exercise, Target, TechniqueName } from '../model/exercise';
import { INSTRUMENTS, noteNameWithOctave, positionsFor, type FretPos, type Instrument, type InstrumentId } from '../model/instrument';
import type { SongBar, SongBeat, SongData, SongNote, SongSection, SongTrack } from './types';

export interface ConvertOptions {
  /** Index in `SongData.tracks`. */
  track: number;
  instrument: InstrumentId;
  /** Playback bars: from (inclusive) to (exclusive). Default the whole song. */
  fromBar?: number;
  toBar?: number;
  /** 0.5..1, default 1: tempo multiplier. */
  speed?: number;
  /** Hammer-ons, slides and bends as technique targets (default true). */
  techniques?: boolean;
  /** Semitones to move the whole track (a multiple of 12). Default: automatic (guitar track on a bass and the other way round). */
  shift?: number;
}

export type SkipReason = 'impossible' | 'dead' | 'grace';

/** One thing the view draws: a target, or a note that is not one. */
export interface PlanNote {
  bar: number;
  /** Position on the beat axis of the exercise. */
  beat: number;
  /** Length in beats (held notes). */
  beats: number;
  kind: 'note' | 'chord' | 'technique' | 'skipped';
  /** Pitches (after the shift); for a technique the whole path. */
  midis: number[];
  /** Where the player plays them (same order as `midis`). Empty when impossible. */
  positions: FretPos[];
  /** Chord name or technique name. */
  label?: string;
  technique?: TechniqueName;
  /** Index in `exercise.targets`, -1 when it is not a target. */
  target: number;
  reason?: SkipReason;
}

export interface PlanBar {
  index: number;
  scoreIndex: number;
  startBeat: number;
  endBeat: number;
  section: string | null;
  /** Tempo of the bar at the chosen speed (rounded). */
  tempo: number;
}

export interface SongWarning {
  kind: 'tuning' | 'strings' | 'capo' | 'shift' | 'impossible' | 'fast' | 'technique' | 'track';
  /** One line (about 46 characters at most). */
  text: string;
  /** What it means and what to do. */
  detail: string;
}

export interface SongPlan {
  exercise: Exercise;
  notes: PlanNote[];
  bars: PlanBar[];
  warnings: SongWarning[];
  /** Beat axis tempo (quarter notes per minute) at 100 % speed; `exercise.bpm` is this times `speed`. */
  bpm0: number;
  speed: number;
  /** Range in seconds of the song at 100 % speed. */
  startSec: number;
  endSec: number;
  fromBar: number;
  toBar: number;
  /** Semitones the track was moved. */
  shift: number;
  counts: { targets: number; chords: number; techniques: number; impossible: number; dead: number };
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/** Tracks the game can offer: fretted instruments, no drums. */
export function playableTracks(data: SongData): SongTrack[] {
  return data.tracks.filter((t) => t.stringed && !t.percussion && t.notes > 0);
}

/** The track that fits the player's instrument best (guitar track for guitar, bass track for bass), or null when none is playable. */
export function suggestTrack(data: SongData, instrument: InstrumentId): SongTrack | null {
  const want = instrument === 'guitar' ? 'guitar' : 'bass';
  const inst = INSTRUMENTS[instrument];
  let best: { t: SongTrack; score: number } | null = null;
  for (const t of playableTracks(data)) {
    const shift = autoShift(data, t, inst);
    const reach = playableShare(data, t, inst, shift);
    const score = reach + (t.kind === want ? 1 : 0) + (t.tuning.length === inst.openStrings.length ? 0.1 : 0) + (sameTuning(t, inst) ? 0.2 : 0);
    if (!best || score > best.score) best = { t, score };
  }
  return best?.t ?? null;
}

/** True when the track's open strings are exactly the instrument's. */
export function sameTuning(track: SongTrack, inst: Instrument): boolean {
  return track.tuning.length === inst.openStrings.length && track.tuning.every((m, i) => m === inst.openStrings[i]);
}

function playable(inst: Instrument, midi: number): boolean {
  return midi >= Math.min(...inst.openStrings) && midi <= Math.max(...inst.openStrings) + inst.frets && positionsFor(inst, midi).length > 0;
}

/** Share of the track's notes the instrument can sound after moving them `shift` semitones. */
export function playableShare(data: SongData, track: SongTrack, inst: Instrument, shift: number): number {
  let ok = 0;
  let all = 0;
  for (const b of data.beats[track.index] ?? [])
    for (const n of b.notes) {
      if (n.tie || n.dead) continue;
      all++;
      if (playable(inst, n.midi + shift)) ok++;
    }
  return all ? ok / all : 0;
}

/** A guitar track on a bass (or a bass track on a guitar) is moved an octave when that makes more of it playable. */
export function autoShift(data: SongData, track: SongTrack, inst: Instrument): number {
  const isBass = inst.id !== 'guitar';
  if (track.kind === 'other' || (isBass ? track.kind === 'bass' : track.kind === 'guitar')) return 0;
  const candidates = isBass ? [0, -12, -24] : [0, 12, 24];
  let best = 0;
  let bestShare = playableShare(data, track, inst, 0);
  for (const s of candidates.slice(1)) {
    const share = playableShare(data, track, inst, s);
    if (share > bestShare + 0.05) {
      best = s;
      bestShare = share;
    }
  }
  return best;
}

/** Named runs of bars: the markers of the file, or blocks of 4 (8 for long songs) when it has none. */
export function sectionsOf(data: SongData): SongSection[] {
  const bars = data.bars;
  const out: SongSection[] = [];
  const marked = bars.filter((b) => b.section).length;
  if (marked >= 1) {
    const seen = new Map<string, number>();
    bars.forEach((b, i) => {
      if (b.section || (i === 0 && !out.length)) {
        const base = b.section ?? 'Inicio';
        const n = (seen.get(base) ?? 0) + 1;
        seen.set(base, n);
        out.push({ index: out.length, name: n > 1 ? `${base} (${n})` : base, from: i, to: bars.length, automatic: false });
      }
    });
    out.forEach((s, i) => (s.to = out[i + 1]?.from ?? bars.length));
    return out;
  }
  const size = bars.length > 48 ? 8 : 4;
  for (let from = 0; from < bars.length; from += size) {
    const to = Math.min(bars.length, from + size);
    // A short tail joins the previous block.
    if (bars.length - to > 0 && bars.length - to <= size / 2) {
      out.push({ index: out.length, name: `Compases ${from + 1}-${bars.length}`, from, to: bars.length, automatic: true });
      break;
    }
    out.push({ index: out.length, name: `Compases ${from + 1}-${to}`, from, to, automatic: true });
  }
  return out;
}

// ---- chord names ----

const LETTERS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const QUALITIES: [number[], string][] = [
  [[0, 4, 7], ''],
  [[0, 3, 7], 'm'],
  [[0, 4, 7, 10], '7'],
  [[0, 4, 7, 11], 'maj7'],
  [[0, 3, 7, 10], 'm7'],
  [[0, 2, 7], 'sus2'],
  [[0, 5, 7], 'sus4'],
  [[0, 3, 6], 'dim'],
  [[0, 7], '5'],
];

/** "Am", "E5", "G7"... from the pitches, trying every note as the root; the lowest note when nothing fits. */
export function chordNameOf(midis: number[]): string {
  const pcs = [...new Set(midis.map((m) => ((m % 12) + 12) % 12))];
  const lowest = ((Math.min(...midis) % 12) + 12) % 12;
  const roots = [lowest, ...pcs.filter((p) => p !== lowest)];
  for (const root of roots) {
    const set = new Set(pcs.map((p) => (p - root + 12) % 12));
    for (const [shape, name] of QUALITIES) if (shape.length === set.size && shape.every((i) => set.has(i))) return LETTERS[root] + name;
  }
  return `${LETTERS[lowest]}*`;
}

// ---- placing notes on the player's instrument ----

/**
 * Where to play `midi`: the string at the same height from the top as in the file when it works (so an identical tuning gives the
 * identical fret), else the position closest to it. `used` = strings already taken by the rest of a chord.
 */
function place(inst: Instrument, track: SongTrack, note: SongNote, midi: number, used: Set<number>): FretPos | null {
  const options = positionsFor(inst, midi).filter((p) => !used.has(p.string));
  if (!options.length) return null;
  const fromTop = track.tuning.length - note.string;
  const ideal = inst.openStrings.length - 1 - fromTop;
  const ref = note.fret + track.capo;
  let best = options[0];
  let bestCost = Infinity;
  for (const p of options) {
    const cost = Math.abs(p.string - ideal) * 3 + Math.abs(p.fret - ref);
    if (cost < bestCost) {
      bestCost = cost;
      best = p;
    }
  }
  return best;
}

interface Group {
  beats: SongBeat[];
  sec: number;
  dur: number;
  bar: number;
  chord?: string;
  grace: boolean;
  notes: SongNote[];
}

function groupBeats(beats: SongBeat[], startSec: number, endSec: number): Group[] {
  const groups: Group[] = [];
  for (const b of beats) {
    if (b.sec < startSec - 1e-6 || b.sec >= endSec - 1e-6) continue;
    const last = groups[groups.length - 1];
    if (last && Math.abs(b.sec - last.sec) < 0.01 && b.grace === last.grace) {
      last.beats.push(b);
      last.notes.push(...b.notes);
      last.dur = Math.max(last.dur, b.dur);
      last.chord = last.chord ?? b.chord;
    } else groups.push({ beats: [b], sec: b.sec, dur: b.dur, bar: b.bar, chord: b.chord, grace: b.grace, notes: [...b.notes] });
  }
  return groups;
}

const SLIDE_DIST = 1;

/** Converts one track of a song. See the header for the rules. */
export function convertSong(data: SongData, opts: ConvertOptions): SongPlan {
  const track = data.tracks[opts.track];
  if (!track || !track.stringed || track.percussion) throw new Error('Esa pista no se puede tocar con guitarra ni bajo.');
  const inst = INSTRUMENTS[opts.instrument];
  const speed = clamp(opts.speed ?? 1, 0.25, 1.5);
  const fromBar = clamp(opts.fromBar ?? 0, 0, data.bars.length - 1);
  const toBar = clamp(opts.toBar ?? data.bars.length, fromBar + 1, data.bars.length);
  const startSec = data.bars[fromBar].startSec;
  const endSec = data.bars[toBar - 1].endSec;
  const shift = opts.shift ?? autoShift(data, track, inst);
  const useTech = opts.techniques !== false;
  const bpm0 = data.bars[fromBar].tempo;
  const toBeat = (sec: number) => ((sec - startSec) * bpm0) / 60;
  const exBpm = Math.round(bpm0 * speed * 100) / 100;

  const groups = groupBeats(data.beats[track.index] ?? [], startSec, endSec);
  const consumed = new Set<string>();
  const notes: PlanNote[] = [];
  const targets: Target[] = [];
  const ordinal = new Map<number, number>();
  const counts = { targets: 0, chords: 0, techniques: 0, impossible: 0, dead: 0 };
  const itemId = (bar: number) => {
    const k = (ordinal.get(bar) ?? 0) + 1;
    ordinal.set(bar, k);
    return `song:${data.id}t${track.index}:m${bar + 1}:n${k}`;
  };
  const sh = (m: number) => m + shift;

  const findNext = (from: number, id: number): { gi: number; note: SongNote } | null => {
    for (let gi = from + 1; gi < Math.min(groups.length, from + 8); gi++) {
      const n = groups[gi].notes.find((x) => x.id === id);
      if (n) return { gi, note: n };
    }
    return null;
  };

  const skipped = (g: Group, reason: SkipReason, midis: number[]) => {
    notes.push({ bar: g.bar, beat: toBeat(g.sec), beats: (g.dur * bpm0) / 60, kind: 'skipped', midis, positions: [], target: -1, reason });
  };

  groups.forEach((g, gi) => {
    if (g.grace) return;
    const live = g.notes.filter((n) => !n.tie && !consumed.has(`${gi}:${n.id}`));
    const dead = live.filter((n) => n.dead);
    const sounding = live.filter((n) => !n.dead);
    if (!sounding.length) {
      if (dead.length) {
        counts.dead++;
        skipped(g, 'dead', []);
      }
      return;
    }
    const beat = toBeat(g.sec);
    const beats = (g.dur * bpm0) / 60;

    // The notes this instrument can sound, lowest first; the rest are impossible.
    const sorted = [...sounding].sort((a, b) => a.midi - b.midi);
    const possible = sorted.filter((n) => playable(inst, sh(n.midi)));
    if (possible.length < sorted.length) {
      for (const n of sorted) if (!possible.includes(n)) counts.impossible++;
    }
    if (!possible.length) {
      skipped(g, 'impossible', sorted.map((n) => sh(n.midi)));
      return;
    }
    // A bass plays one note at a time: keep the lowest.
    const kept = inst.id === 'guitar' ? possible : [possible[0]];

    // ---- techniques (one note on its own) ----
    if (useTech && kept.length === 1 && sounding.length === 1 && possible.length === 1) {
      const n = kept[0];
      let path: number[] | null = null;
      let name: TechniqueName | null = null;
      let semitones: number | undefined;
      let release = false;
      let lastGi = gi;
      let moveBeats = beats;
      const used: [number, number][] = [];
      if (n.hammerTo !== undefined) {
        const chain: number[] = [sh(n.midi)];
        let cur = n;
        let at = gi;
        const hits: [number, number][] = [];
        while (cur.hammerTo !== undefined && chain.length < 5) {
          const next = findNext(at, cur.hammerTo);
          if (!next || next.note.midi === cur.midi || !playable(inst, sh(next.note.midi))) break;
          chain.push(sh(next.note.midi));
          hits.push([next.gi, next.note.id]);
          cur = next.note;
          at = next.gi;
        }
        if (chain.length >= 2) {
          path = chain;
          lastGi = at;
          used.push(...hits);
          name = chain.length === 2 ? (chain[1] > chain[0] ? 'hammer' : 'pull') : 'legato';
        }
      } else if ((n.slide === 'shift' || n.slide === 'legato') && n.slideTo !== undefined) {
        const next = findNext(gi, n.slideTo);
        if (next && Math.abs(next.note.midi - n.midi) >= SLIDE_DIST && playable(inst, sh(next.note.midi))) {
          path = [sh(n.midi), sh(next.note.midi)];
          name = 'slide';
          lastGi = next.gi;
          used.push([next.gi, next.note.id]);
        }
      } else if (n.bend && n.bend.length >= 2 && n.bend[0].semis === 0) {
        const peak = Math.max(...n.bend.map((p) => p.semis));
        const endSemis = n.bend[n.bend.length - 1].semis;
        const semis = Math.round(peak);
        if (semis >= 1 && semis <= (inst.id === 'guitar' ? 2 : 1) && Math.abs(peak - semis) < 0.26) {
          path = [sh(n.midi)];
          name = 'bend';
          semitones = semis;
          release = endSemis < peak - 0.5;
          moveBeats = Math.max(1, beats);
        }
      }
      if (path && name) {
        used.forEach(([i, id]) => consumed.add(`${i}:${id}`));
        if (lastGi > gi) moveBeats = ((groups[lastGi].sec - g.sec) * bpm0) / 60 + 0.5;
        const pos: FretPos[] = [];
        const taken = new Set<number>();
        const first = place(inst, track, n, path[0], taken);
        if (first) pos.push(first);
        // The destinations stay where the move goes: same string when it can (a hammer-on or slide never changes string).
        for (let i = 1; i < path.length; i++) {
          const f = first && first.fret + (path[i] - path[0]) >= 0 && first.fret + (path[i] - path[0]) <= inst.frets ? { string: first.string, fret: first.fret + (path[i] - path[0]) } : null;
          if (f) pos.push(f);
        }
        const kind: Target['kind'] = { type: 'technique', technique: name, path, ...(first ? { pos: first } : {}), ...(semitones ? { semitones } : {}), ...(release ? { release: true } : {}) };
        const idx = targets.length;
        targets.push({ itemId: itemId(g.bar), kind, beat, beats: Math.max(1, moveBeats) });
        notes.push({ bar: g.bar, beat, beats: Math.max(beats, moveBeats), kind: 'technique', midis: path, positions: pos.length === path.length ? pos : first ? [first] : [], label: name, technique: name, target: idx });
        counts.targets++;
        counts.techniques++;
        return;
      }
    }

    // ---- notes and chords ----
    const used = new Set<number>();
    const positions: FretPos[] = [];
    const midis: number[] = [];
    for (const n of kept) {
      const p = place(inst, track, n, sh(n.midi), used);
      if (!p) continue;
      used.add(p.string);
      positions.push(p);
      midis.push(sh(n.midi));
    }
    if (!midis.length) {
      counts.impossible += kept.length;
      skipped(g, 'impossible', kept.map((n) => sh(n.midi)));
      return;
    }
    const idx = targets.length;
    if (midis.length === 1) {
      targets.push({ itemId: itemId(g.bar), kind: { type: 'note', midi: midis[0], pos: positions[0] }, beat, beats });
      notes.push({ bar: g.bar, beat, beats, kind: 'note', midis, positions, target: idx });
    } else {
      const order = midis.map((_, i) => i).sort((a, b) => midis[a] - midis[b]);
      const sm = order.map((i) => midis[i]);
      const sp = order.map((i) => positions[i]);
      const name = g.chord ?? chordNameOf(sm);
      targets.push({ itemId: itemId(g.bar), kind: { type: 'chord', name, midis: sm, shape: sp }, beat, beats, chord: counts.chords });
      notes.push({ bar: g.bar, beat, beats, kind: 'chord', midis: sm, positions: sp, label: name, target: idx });
      counts.chords++;
    }
    counts.targets++;
  });

  notes.sort((a, b) => a.beat - b.beat);
  // `target` indices follow the target order, which is already time order.
  const exercise: Exercise = {
    id: `song:${data.id}t${track.index}:${fromBar}-${toBar}:${Math.round(speed * 100)}`,
    skill: 'songs',
    instrument: opts.instrument,
    timed: true,
    bpm: exBpm,
    targets,
  };

  const bars: PlanBar[] = data.bars.slice(fromBar, toBar).map((b: SongBar) => ({
    index: b.index,
    scoreIndex: b.scoreIndex,
    startBeat: toBeat(b.startSec),
    endBeat: toBeat(b.endSec),
    section: b.section,
    tempo: Math.round(b.tempo * speed),
  }));

  return {
    exercise,
    notes,
    bars,
    warnings: warningsFor(track, inst, shift, counts, targets, exBpm),
    bpm0,
    speed,
    startSec,
    endSec,
    fromBar,
    toBar,
    shift,
    counts,
  };
}

function tuningText(open: number[]): string {
  return open.map((m) => noteNameWithOctave(m)).join(' ');
}

/** What the player must know before playing this track on this instrument. */
export function warningsFor(track: SongTrack, inst: Instrument, shift: number, counts: { impossible: number; techniques: number }, targets: Target[], bpm: number): SongWarning[] {
  const out: SongWarning[] = [];
  const S = track.tuning.length;
  const P = inst.openStrings.length;
  if (S !== P) {
    out.push({
      kind: 'strings',
      text: `La pista es de ${S} cuerdas y tu instrumento de ${P}`,
      detail: `Las notas que tu instrumento no puede dar (${S > P ? 'cuerdas de más' : 'sin esa cuerda'}) no puntúan. El juego oye el tono, no la cuerda.`,
    });
  }
  if (!sameTuning(track, inst) && S === P) {
    const diffs = track.tuning.map((m, i) => m - inst.openStrings[i]);
    const all = diffs.every((d) => d === diffs[0]);
    const text = all ? `Afinación ${Math.abs(diffs[0])} semitono${Math.abs(diffs[0]) === 1 ? '' : 's'} ${diffs[0] < 0 ? 'más grave' : 'más aguda'}` : diffs.slice(1).every((d) => d === 0) ? 'Afinación con la cuerda grave distinta' : 'Afinación distinta de la tuya';
    out.push({
      kind: 'tuning',
      text,
      detail: `El archivo afina ${tuningText(track.tuning)}; tu instrumento ${tuningText(inst.openStrings)}. Afina como el archivo para tocar las mismas posiciones, o toca esas notas donde suenen igual: el juego oye el tono. Los números de traste del juego son los de TU afinación.`,
    });
  }
  if (track.capo > 0) {
    out.push({ kind: 'capo', text: `La pista usa cejilla en el traste ${track.capo}`, detail: `Las notas que oye el juego son las que suenan con la cejilla. Los números de traste del juego cuentan desde la cejuela, sin cejilla (o pon la cejilla y réstala).` });
  }
  if (shift !== 0) {
    out.push({
      kind: 'shift',
      text: `Notas movidas ${Math.abs(shift / 12)} octava${Math.abs(shift) === 12 ? '' : 's'} ${shift < 0 ? 'abajo' : 'arriba'}`,
      detail: `La pista ${track.kind === 'guitar' ? 'de guitarra' : 'de bajo'} no cabe en tu instrumento tal cual: se toca ${Math.abs(shift / 12)} octava${Math.abs(shift) === 12 ? '' : 's'} ${shift < 0 ? 'más grave' : 'más aguda'}.`,
    });
  }
  if (counts.impossible > 0) {
    out.push({ kind: 'impossible', text: `${counts.impossible} nota${counts.impossible === 1 ? '' : 's'} que tu instrumento no alcanza`, detail: 'Salen en gris y no puntúan: no se te pedirá nada que tu instrumento no pueda dar.' });
  }
  let fast = 0;
  const secs = targets.map((t) => ((t.beat ?? 0) * 60) / bpm);
  for (let i = 1; i < secs.length; i++) if (secs[i] - secs[i - 1] < 0.14) fast++;
  if (fast > 0) out.push({ kind: 'fast', text: `${fast} nota${fast === 1 ? '' : 's'} muy seguida${fast === 1 ? '' : 's'}`, detail: 'Hay golpes a menos de 0,14 s de otro: el detector los separa mal. Baja la velocidad.' });
  if (counts.techniques > 0) out.push({ kind: 'technique', text: `${counts.techniques} ligado${counts.techniques === 1 ? '' : 's'}, slide${counts.techniques === 1 ? '' : 's'} o bend${counts.techniques === 1 ? '' : 's'}`, detail: 'Se puntúan como técnica: una sola púa y el tono se mueve; si picas cada nota vale, pero no es limpio.' });
  return out;
}

/** Tracks that cannot be offered, with the reason (drums, keyboards): for the UI to explain why they are missing. */
export function hiddenTracks(data: SongData): { track: SongTrack; reason: string }[] {
  return data.tracks.filter((t) => !t.stringed || t.percussion || t.notes === 0).map((track) => ({ track, reason: track.percussion ? 'batería' : !track.stringed ? 'no es de cuerdas' : 'vacía' }));
}
