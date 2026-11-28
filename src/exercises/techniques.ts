/**
 * Techniques (Diana / Cohete): slides, hammer-ons, pull-offs, legato series and bends. Untimed up to level 9 (the player
 * sets the pace; Cohete adds its own time limit), level 10 is timed: a pluck on the beat and the move before the next.
 *
 * Guitar levels (one new difficulty each):
 *  1 slide of two frets (up or down)        6 bend of a semitone
 *  2 long slide, three to five frets        7 bend of a tone
 *  3 hammer-on                              8 bend and release
 *  4 pull-off                               9 a mix of everything above
 *  5 legato series (three or four notes)    10 the mix, on the beat
 *
 * Bass (own plan): bends of a tone are not realistic on a bass, so level 7 asks for the longest slides instead (four and
 * five frets) and the bend with release stays at a semitone. Everything else is the same.
 *
 * Every target is a `technique` kind: the first note of `path` is plucked and the rest is reached without plucking again.
 * The detector hears the pitch, not the string: a target never relies on telling two positions of one pitch apart.
 *
 * itemIds are COARSE (technique family + string, no frets): "techniques:slide:s3" (short or long), "techniques:legato:s3" (hammer-on,
 * pull-off and legato series: one family, the direction is not a separate skill), "techniques:bend:s3:+1" and "techniques:bend:s3:+1:r"
 * (with release). The first version also carried the frets ("techniques:hammer:s3:f4>f7"): the pool was so large that a review round could
 * hardly ever repeat a weak item (14 % of them were covered) and the mastery of one exact movement never came back. Profiles saved with
 * those ids keep them as orphans in their mastery: nothing updates them any more and the review ignores them (`isLegacyItemId`, review.ts).
 */
import type { Exercise, Target, TechniqueKind, TechniqueName } from '../model/exercise';
import { INSTRUMENTS, midiAt, type FretPos, type Instrument, type InstrumentId } from '../model/instrument';
import { clampLevel, DEFAULT_LENGTH, exerciseId, makeRng, pick, pickInt, type GenerateOptions } from './common';

export const TECHNIQUES_BPM = 72;
/** Beats between the plucks of the timed level, and the beats a target gets to complete its move. */
export const TECHNIQUES_SPACING = 3;
export const TECHNIQUES_MOVE_BEATS = 2;

type Kind = 'slide' | 'hammer' | 'pull' | 'series' | 'bend' | 'bendRelease';

interface Spec {
  kinds: Kind[];
  /** Frets a slide covers, inclusive range. */
  slide: [number, number];
  /** Semitones of a bend (guitar). */
  bend: number;
}

function specFor(instrument: InstrumentId, level: number): Spec {
  const bass = instrument !== 'guitar';
  const lv = clampLevel(level);
  const all: Kind[] = ['slide', 'hammer', 'pull', 'series', 'bend', 'bendRelease'];
  const table: Spec[] = [
    { kinds: ['slide'], slide: [2, 2], bend: 1 },
    { kinds: ['slide'], slide: [3, 5], bend: 1 },
    { kinds: ['hammer'], slide: [2, 2], bend: 1 },
    { kinds: ['pull'], slide: [2, 2], bend: 1 },
    { kinds: ['series'], slide: [2, 2], bend: 1 },
    { kinds: ['bend'], slide: [2, 2], bend: 1 },
    bass ? { kinds: ['slide'], slide: [4, 5], bend: 1 } : { kinds: ['bend'], slide: [2, 2], bend: 2 },
    { kinds: ['bendRelease'], slide: [2, 2], bend: 1 },
    { kinds: all, slide: [2, 5], bend: bass ? 1 : 2 },
    { kinds: all, slide: [2, 5], bend: bass ? 1 : 2 },
  ];
  return table[lv - 1];
}

/** Highest fret a technique starts or ends on: slides and ligados stay in the first positions. */
const MAX_FRET = 12;

function fretRange(inst: Instrument, kind: Kind, span: number, r: () => number): { string: number; fret: number } {
  const n = inst.openStrings.length;
  if (kind === 'bend' || kind === 'bendRelease') {
    // A bend needs room above the note and a string that can take it: the upper strings, from the 5th fret.
    const strings = inst.id === 'guitar' ? [2, 3, 4, 5] : [n - 2, n - 1];
    const string = pick(r, strings);
    return { string, fret: 5 + pickInt(r, 6) };
  }
  const string = pickInt(r, n);
  // Leave room for the span above the starting fret, so a slide can go up or down from the same place.
  return { string, fret: 1 + pickInt(r, MAX_FRET - span) };
}

function build(inst: Instrument, kind: Kind, spec: Spec, r: () => number): Target {
  const at = (p: FretPos) => midiAt(inst, p);
  switch (kind) {
    case 'slide': {
      const span = spec.slide[0] + pickInt(r, spec.slide[1] - spec.slide[0] + 1);
      const base = fretRange(inst, kind, span, r);
      const up = r() < 0.5;
      const from = up ? base.fret : base.fret + span;
      const to = up ? base.fret + span : base.fret;
      const pos = { string: base.string, fret: from };
      return {
        itemId: `techniques:slide:s${base.string}`,
        kind: { type: 'technique', technique: 'slide', path: [at(pos), at({ string: base.string, fret: to })], pos },
      };
    }
    case 'hammer':
    case 'pull': {
      const step = 1 + pickInt(r, 3);
      const base = fretRange(inst, kind, step, r);
      const lo = base.fret;
      const hi = base.fret + step;
      const from = kind === 'hammer' ? lo : hi;
      const to = kind === 'hammer' ? hi : lo;
      const pos = { string: base.string, fret: from };
      return {
        itemId: `techniques:legato:s${base.string}`,
        kind: { type: 'technique', technique: kind, path: [at(pos), at({ string: base.string, fret: to })], pos },
      };
    }
    case 'series': {
      const step = 1 + pickInt(r, 2);
      const base = fretRange(inst, kind, 2 * step, r);
      // up-up, up-down, up-down-up: always starts with a note that is plucked and a hammer-on.
      const shape = pick(r, [[0, 1, 2], [0, 1, 0], [0, 1, 0, 1], [0, 1, 2, 1]]);
      const frets = shape.map((k) => base.fret + k * step);
      const pos = { string: base.string, fret: frets[0] };
      return {
        itemId: `techniques:legato:s${base.string}`,
        kind: { type: 'technique', technique: 'legato', path: frets.map((fret) => at({ string: base.string, fret })), pos },
      };
    }
    case 'bend':
    case 'bendRelease': {
      const base = fretRange(inst, kind, 0, r);
      const pos = { string: base.string, fret: base.fret };
      const release = kind === 'bendRelease';
      return {
        itemId: `techniques:bend:s${base.string}:+${spec.bend}${release ? ':r' : ''}`,
        kind: { type: 'technique', technique: 'bend', path: [at(pos)], semitones: spec.bend, release, pos },
      };
    }
  }
}

export function generateTechniques(opts: GenerateOptions): Exercise {
  const level = clampLevel(opts.level);
  const inst = INSTRUMENTS[opts.instrument];
  const spec = specFor(opts.instrument, level);
  const r = makeRng(opts.seed, 7);
  const length = opts.length ?? DEFAULT_LENGTH;
  const timed = level === 10;
  const targets: Target[] = [];
  let prevId = '';
  let prevKind: Kind | undefined;
  for (let i = 0; i < length; i++) {
    let t: Target | undefined;
    for (let tries = 0; tries < 12; tries++) {
      // A mix never repeats a kind twice in a row.
      const kinds = spec.kinds.length > 1 ? spec.kinds.filter((k) => k !== prevKind) : spec.kinds;
      const kind = pick(r, kinds);
      const c = build(inst, kind, spec, r);
      if (c.itemId !== prevId) {
        t = c;
        prevKind = kind;
        break;
      }
    }
    t ??= build(inst, spec.kinds[0], spec, r);
    prevId = t.itemId;
    if (timed) {
      t.beat = i * TECHNIQUES_SPACING;
      t.beats = TECHNIQUES_MOVE_BEATS;
    }
    targets.push(t);
  }
  const ex: Exercise = { id: exerciseId('techniques', inst.id, level, opts.seed), skill: 'techniques', instrument: inst.id, timed, targets };
  if (timed) ex.bpm = TECHNIQUES_BPM;
  return ex;
}

/** Short Spanish name of a technique for the screens. */
export function techniqueName(kind: TechniqueKind): string {
  const n = kind.path.length - 1;
  switch (kind.technique) {
    case 'slide':
      return `Slide de ${Math.abs(kind.path[1] - kind.path[0])} trastes ${kind.path[1] > kind.path[0] ? 'hacia arriba' : 'hacia abajo'}`;
    case 'hammer':
      return 'Hammer-on';
    case 'pull':
      return 'Pull-off';
    case 'legato':
      return `Ligados en serie (${n} cambios)`;
    case 'bend':
      return `Bend de ${kind.semitones === 2 ? 'un tono' : 'medio tono'}${kind.release ? ' y suelta' : ''}`;
  }
}

export type { TechniqueName };
