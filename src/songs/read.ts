/**
 * Reads a Guitar Pro / alphaTex file with alphaTab and flattens it into `SongData` (see types.ts). This and `synth.ts` are the ONLY
 * modules of the project that import alphaTab: it is big, so the scenes load them with a dynamic `import()` (own chunk in the build).
 *
 * Formats: whatever `ScoreLoader` reads (.gp3, .gp4, .gp5, .gpx, .gp). `readTex` reads alphaTex (tests, the browser script).
 * The way out is `exportGp` (a .gp file, for tests and `scripts/songs-fake.cjs`): alphaTab has no GP5 writer.
 */
import * as alphaTab from '@coderline/alphatab';
import { songId } from './id';
import type { SongBar, SongBeat, SongData, SongNote, SongTrack, TrackKind } from './types';

export type AlphaScore = alphaTab.model.Score;

/** A song as loaded: the plain data for the game and the score itself (the synthesizer needs it). */
export interface LoadedSong {
  data: SongData;
  score: AlphaScore;
}

/** Thrown when a file is not something alphaTab can read; the message is meant for the player (Spanish). */
export class SongReadError extends Error {}

const TICKS_PER_QUARTER = 960;

// alphaTab logs warnings of its parsers to the console; the game reports problems itself.
alphaTab.Logger.logLevel = alphaTab.LogLevel.None;

function settings(): alphaTab.Settings {
  const s = new alphaTab.Settings();
  s.core.enableLazyLoading = false;
  return s;
}

/** Loads a Guitar Pro file from its bytes. */
export function readFile(bytes: Uint8Array): LoadedSong {
  let score: AlphaScore;
  try {
    score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(bytes, settings());
  } catch (e) {
    throw new SongReadError(readableError(e));
  }
  return finish(score, songId(bytes));
}

/** Loads a score written in alphaTex. */
export function readTex(tex: string): LoadedSong {
  let score: AlphaScore;
  try {
    score = alphaTab.importer.ScoreLoader.loadAlphaTex(tex, settings());
  } catch (e) {
    throw new SongReadError(readableError(e));
  }
  return finish(score, songId(new TextEncoder().encode(tex)));
}

/** The .gp (Guitar Pro 7+) bytes of a score. */
export function exportGp(score: AlphaScore): Uint8Array {
  return new alphaTab.exporter.Gp7Exporter().export(score, settings());
}

function readableError(e: unknown): string {
  if (e instanceof alphaTab.importer.UnsupportedFormatError) return 'El archivo no es un formato de Guitar Pro que se pueda leer (.gp, .gp3, .gp4, .gp5, .gpx).';
  return 'No se pudo leer el archivo: parece dañado o no es de Guitar Pro.';
}

interface Segment {
  tick: number;
  bpm: number;
}

function finish(score: AlphaScore, id: string): LoadedSong {
  if (!score.tracks.length || !score.masterBars.length) throw new SongReadError('El archivo no tiene música.');
  const midi = new alphaTab.midi.MidiFile();
  const generator = new alphaTab.midi.MidiFileGenerator(score, settings(), new alphaTab.midi.AlphaSynthMidiFileHandler(midi));
  generator.generate();
  const passes = generator.tickLookup.masterBars;
  if (!passes.length) throw new SongReadError('El archivo no tiene música.');

  // Tempo map in ticks, then in seconds.
  const segments: Segment[] = [];
  for (const pass of passes) for (const c of pass.tempoChanges) segments.push({ tick: c.tick, bpm: c.tempo });
  if (!segments.length || segments[0].tick > 0) segments.unshift({ tick: 0, bpm: score.tempo || 120 });
  segments.sort((a, b) => a.tick - b.tick);
  const secAtSegment: number[] = [0];
  for (let i = 1; i < segments.length; i++) secAtSegment.push(secAtSegment[i - 1] + ((segments[i].tick - segments[i - 1].tick) / TICKS_PER_QUARTER) * (60 / segments[i - 1].bpm));
  const segmentAt = (tick: number): number => {
    let lo = 0;
    let hi = segments.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (segments[mid].tick <= tick) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const tickToSec = (tick: number): number => {
    const k = segmentAt(tick);
    return secAtSegment[k] + ((tick - segments[k].tick) / TICKS_PER_QUARTER) * (60 / segments[k].bpm);
  };

  const bars: SongBar[] = passes.map((p, index) => {
    const mb = p.masterBar;
    const text = mb.section ? (mb.section.text || mb.section.marker || '').trim() : '';
    return {
      index,
      scoreIndex: mb.index,
      startSec: tickToSec(p.start),
      endSec: tickToSec(p.end),
      startTick: p.start,
      endTick: p.end,
      tempo: segments[segmentAt(p.start)].bpm,
      num: mb.timeSignatureNumerator,
      den: mb.timeSignatureDenominator,
      section: text || null,
    };
  });

  const tracks: SongTrack[] = [];
  const beats: SongBeat[][] = [];
  for (const track of score.tracks) {
    const staff = track.staves[0];
    const percussion = !!staff?.isPercussion || track.isPercussion;
    const stringed = !!staff && staff.isStringed && staff.tuning.length > 0 && !percussion;
    const tuning = stringed ? [...staff.tuning].reverse() : []; // alphaTab lists the highest string first
    const capo = staff?.capo ?? 0;
    const list: SongBeat[] = [];
    if (stringed) {
      passes.forEach((pass, barIndex) => {
        const bar = staff.bars[pass.masterBar.index];
        if (!bar) return;
        for (const voice of bar.voices) {
          for (const beat of voice.beats) {
            if (beat.isRest || beat.isEmpty) continue;
            const notes: SongNote[] = [];
            for (const n of beat.notes) {
              const note = readNote(n);
              if (note) notes.push(note);
            }
            if (!notes.length) continue;
            const start = pass.start + beat.playbackStart;
            const sec = tickToSec(start);
            const out: SongBeat = { bar: barIndex, sec, dur: tickToSec(start + beat.playbackDuration) - sec, notes, grace: beat.graceType !== alphaTab.model.GraceType.None };
            const chord = beat.chord?.name?.trim();
            if (chord) out.chord = chord;
            list.push(out);
          }
        }
      });
      list.sort((a, b) => a.sec - b.sec);
    }
    const program = track.playbackInfo.program;
    const kind = classify(stringed, tuning, program);
    tracks.push({
      index: track.index,
      name: (track.name || '').trim() || `Pista ${track.index + 1}`,
      program,
      channels: [...new Set([track.playbackInfo.primaryChannel, track.playbackInfo.secondaryChannel])],
      percussion,
      stringed,
      tuning,
      capo,
      kind,
      notes: list.reduce((s, b) => s + b.notes.filter((n) => !n.tie && !n.dead).length, 0),
    });
    beats.push(list);
  }

  return {
    score,
    data: {
      id,
      title: (score.title || '').trim() || 'Sin título',
      artist: (score.artist || '').trim(),
      bars,
      tracks,
      beats,
      tempos: segments.map((s, i) => ({ sec: secAtSegment[i], bpm: s.bpm })),
      seconds: bars.length ? bars[bars.length - 1].endSec : 0,
      tickShift: midi.tickShift,
    },
  };
}

function classify(stringed: boolean, tuning: number[], program: number): TrackKind {
  if (!stringed) return 'other';
  if (program >= 32 && program <= 39) return 'bass';
  if (program >= 24 && program <= 31) return 'guitar';
  return tuning.length <= 5 && Math.max(...tuning) <= 50 ? 'bass' : 'guitar';
}

function readNote(n: alphaTab.model.Note): SongNote | null {
  if (!n.isStringed) return null;
  const out: SongNote = {
    id: n.id,
    string: n.string,
    fret: n.fret,
    midi: n.realValue,
    tie: n.isTieDestination,
    dead: n.isDead,
    ghost: n.isGhost,
    slide: 'none',
  };
  if (n.isHammerPullOrigin && n.hammerPullDestination) out.hammerTo = n.hammerPullDestination.id;
  const so = n.slideOutType;
  if (so === alphaTab.model.SlideOutType.Shift || so === alphaTab.model.SlideOutType.Legato) {
    if (n.slideTarget) {
      out.slide = so === alphaTab.model.SlideOutType.Shift ? 'shift' : 'legato';
      out.slideTo = n.slideTarget.id;
    } else out.slide = 'out';
  } else if (so !== alphaTab.model.SlideOutType.None) out.slide = 'out';
  if (n.hasBend && n.bendPoints && n.bendPoints.length) out.bend = n.bendPoints.map((p) => ({ at: p.offset / 60, semis: p.value / 2 }));
  return out;
}
