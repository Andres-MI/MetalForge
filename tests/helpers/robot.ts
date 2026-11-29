/**
 * Robot player: turns an Exercise into audio (Karplus-Strong), with injectable mistakes, runs it through
 * the real Detector and the Judge, and returns the summary.
 *
 * Mistakes are applied to an EXACT number of targets (round(rate * n), chosen with the seed) so a test
 * of "30% wrong" measures 30%, not a lucky or unlucky draw.
 */
import { Detector, type DetectorEvent } from '../../src/detection/detector';
import type { Exercise, Target } from '../../src/model/exercise';
import { INSTRUMENTS, midiAt, pitchRange, positionsFor } from '../../src/model/instrument';
import { Judge, type JudgeOptions } from '../../src/scoring/judge';
import { ListenGate } from '../../src/game/listenGate';
import { echoKick, KICK_VOLUME, renderKickTrack } from '../../src/game/strumming/kick';
import { kickBeats } from '../../src/game/strumming/pattern';
import { chordSet } from '../../src/scoring/chordSet';
import { nearestWrong, shapeOf } from '../../scripts/bench-chords';
import type { RoundSummary, ScoredTarget } from '../../src/scoring/types';
import { bendCurve, renderPlucks, renderTechniques, rng, slideCurve, stepCurve, type PitchPoint, type PluckedNote, type TechniqueNote } from '../../src/synth/karplus';

export const SR = 48000;

export interface RobotOptions {
  /** Share of targets played with a wrong pitch. */
  wrongRate?: number;
  /**
   * Share of CHORD targets strummed as the nearest wrong chord of the list (E for Em, Am for C...), whole shape,
   * not just a shifted note. Exact count like `wrongRate`. Untimed: the player then tries again with the right one.
   */
  wrongChordRate?: number;
  /** Share of targets not played at all (timed only: untimed exercises would wait forever). */
  skipRate?: number;
  /**
   * Share of `pitchClass` targets (any octave is right) played one octave away from the default one. Exact count like
   * `wrongRate`; no effect on the other kinds. Draws from the random stream only when it is set.
   */
  otherOctaveRate?: number;
  /** Constant delay of every pluck, in milliseconds. */
  delayMs?: number;
  seed?: number;
  /** Seconds of silence before beat 0 / the first note. */
  leadIn?: number;
  /** Seconds between notes when the exercise is untimed. */
  untimedGap?: number;
  noise?: number;
  /** Technique targets: share of legato targets played with new picks instead of legato (exact count). */
  pickRate?: number;
  /** Technique targets: share of bends that only reach half of the goal (the string is let go early). */
  underbendRate?: number;
  /** Chords are verified spectrally (the real path). Default true; false = the old pitch-class verifier. */
  spectralChords?: boolean;
  judge?: JudgeOptions;
  /**
   * Bass strumming: the game's kick drum sounds on beats 1 and 3 (mixed into the audio as the speakers would). `'raw'` = the
   * detector's events go to the judge as they are (what happened before the echo filter); `'filtered'` = through the session's
   * gate with `echoKick` (what the game does now).
   */
  kick?: 'raw' | 'filtered';
  /** Level of the kick in the audio the microphone hears: the game plays it at `KICK_VOLUME` and the room takes some of it (default `KICK_VOLUME` x 0.5). */
  kickGain?: number;
}

export interface RobotRun {
  summary: RoundSummary;
  results: ScoredTarget[];
  events: DetectorEvent[];
  seconds: number;
}

function chooseExact(r: () => number, n: number, rate: number): Set<number> {
  const k = Math.round(rate * n);
  const idx = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  return new Set(idx.slice(0, k));
}

function stringFor(exercise: Exercise, midi: number, target: Target): number {
  const inst = INSTRUMENTS[exercise.instrument];
  if (target.kind.type === 'note' && target.kind.pos) return target.kind.pos.string;
  return positionsFor(inst, midi)[0]?.string ?? 0;
}

/** The plucks that satisfy a target (one for notes, one per string for a chord). */
function correctPlucks(exercise: Exercise, target: Target, time: number, rand: () => number, wrong: boolean, wrongChord = false, otherOctave = false): PluckedNote[] {
  const inst = INSTRUMENTS[exercise.instrument];
  const k = target.kind;
  const shift = wrong ? 1 + Math.floor(rand() * 2) : 0; // 1 or 2 semitones off
  switch (k.type) {
    case 'attack': {
      // Strumming on a guitar: every stroke is a strum of the chord being played (the segment's first stroke carries its shape).
      const owner = exercise.skill === 'strumming' && inst.id === 'guitar' ? exercise.targets.find((x) => x.chord === target.chord && x.kind.type === 'chord') : undefined;
      if (owner && owner.kind.type === 'chord') return (owner.kind.shape ?? []).map((p, i) => ({ time: time + i * 0.012, midi: midiAt(inst, p), string: p.string }));
      return [{ time, midi: inst.openStrings[1] + 3, string: 1 }];
    }
    case 'note':
      return [{ time, midi: k.midi + shift, string: stringFor(exercise, k.midi, target) }];
    case 'pitchClass': {
      let midi = inst.openStrings[0] + ((k.pc - inst.openStrings[0] + 120) % 12) + 12;
      if (otherOctave) midi += midi + 12 <= Math.max(...inst.openStrings) + 12 ? 12 : -12;
      return [{ time, midi: midi + shift, string: stringFor(exercise, midi, target) }];
    }
    case 'anyOf': {
      const midi = k.midis[Math.floor(rand() * k.midis.length)];
      return [{ time, midi: midi + (wrong ? 1 : 0), string: stringFor(exercise, midi, target) }];
    }
    case 'technique':
      return []; // rendered by `techniqueNote`
    case 'chord': {
      if (wrongChord) {
        const options = nearestWrong(k.name);
        const other = options[Math.floor(rand() * options.length)];
        return shapeOf(other).map((n, i) => ({ time: time + i * 0.012, midi: n.midi, string: n.string }));
      }
      const shape = k.shape ?? [];
      return shape.map((p, i) => ({ time: time + i * 0.012, midi: midiAt(inst, p) + (wrong ? 1 : 0), string: p.string }));
    }
  }
}

/** Seconds a technique target takes in the untimed robot (pluck, move, let it ring). */
const TECH_GAP = 1.6;

/** One string whose pitch follows the technique of the target (slide, hammer-on, pull-off, legato series, bend). */
function techniqueNote(target: Target, time: number, length: number, shift: number, underbend: boolean): TechniqueNote {
  const k = target.kind;
  if (k.type !== 'technique') throw new Error('not a technique target');
  const cents = (i: number) => (k.path[i] - k.path[0]) * 100;
  let curve: PitchPoint[] = [];
  const kicks: TechniqueNote['kicks'] = [];
  switch (k.technique) {
    case 'slide':
      curve = slideCurve(0.25, cents(1), 0.2);
      break;
    case 'hammer':
      curve = stepCurve(0.3, cents(1));
      break;
    case 'pull':
      curve = stepCurve(0.3, cents(1));
      kicks.push({ t: 0.3, velocity: 0.5 });
      break;
    case 'legato':
      for (let i = 1; i < k.path.length; i++) {
        curve.push(...stepCurve(0.25 + (i - 1) * 0.2, cents(i) - cents(i - 1), cents(i - 1)));
        if (k.path[i] < k.path[i - 1]) kicks.push({ t: 0.25 + (i - 1) * 0.2, velocity: 0.5 });
      }
      break;
    case 'bend':
      curve = bendCurve(0.2, (k.semitones ?? 1) * 100 * (underbend ? 0.5 : 1), 0.25, 0.35, k.release ? 0.25 : 0);
      break;
  }
  return { time, midi: k.path[0] + shift, curve: shift ? [] : curve, kicks: shift ? [] : kicks, length, velocity: 0.8 };
}

export function runRobot(exercise: Exercise, opts: RobotOptions = {}): RobotRun {
  const inst = INSTRUMENTS[exercise.instrument];
  const rand = rng(opts.seed ?? 1);
  const n = exercise.targets.length;
  const leadIn = opts.leadIn ?? 1;
  const gap = opts.untimedGap ?? 0.6;
  const delay = (opts.delayMs ?? 0) / 1000;
  const wrongSet = chooseExact(rand, n, opts.wrongRate ?? 0);
  const chordIdx = exercise.targets.map((t, i) => (t.kind.type === 'chord' ? i : -1)).filter((i) => i >= 0);
  const wrongChordSet = new Set([...chooseExact(rand, chordIdx.length, opts.wrongChordRate ?? 0)].map((j) => chordIdx[j]));
  const skipSet = exercise.timed ? chooseExact(rand, n, opts.skipRate ?? 0) : new Set<number>();
  const octaveSet = opts.otherOctaveRate ? chooseExact(rand, n, opts.otherOctaveRate) : new Set<number>();

  const plucks: PluckedNote[] = [];
  const techNotes: TechniqueNote[] = [];
  const techIdx = exercise.targets.map((t, i) => (t.kind.type === 'technique' && t.kind.technique !== 'slide' && t.kind.technique !== 'bend' ? i : -1)).filter((i) => i >= 0);
  const pickSet = new Set([...chooseExact(rand, techIdx.length, opts.pickRate ?? 0)].map((j) => techIdx[j]));
  const bendIdx = exercise.targets.map((t, i) => (t.kind.type === 'technique' && t.kind.technique === 'bend' ? i : -1)).filter((i) => i >= 0);
  const underSet = new Set([...chooseExact(rand, bendIdx.length, opts.underbendRate ?? 0)].map((j) => bendIdx[j]));
  let clock = leadIn;
  exercise.targets.forEach((t, i) => {
    const ideal = exercise.timed ? leadIn + ((t.beat ?? 0) * 60) / (exercise.bpm ?? 60) : clock;
    if (skipSet.has(i)) return;
    if (t.kind.type === 'technique') {
      // Songs: the next target may come soon after the move; the technique gets the time up to it.
      const next = exercise.targets[i + 1]?.beat;
      const spacing = exercise.timed ? (exercise.skill === 'songs' && next !== undefined ? ((next - (t.beat ?? 0)) * 60) / (exercise.bpm ?? 60) : (3 * 60) / (exercise.bpm ?? 60)) : TECH_GAP;
      const length = Math.min(1.5, spacing - 0.1);
      let at = (exercise.timed ? ideal : clock) + delay;
      if (wrongSet.has(i)) {
        // A wrong pluck (a semitone or two off). Timed: it takes the place of the right one. Untimed: the player tries again.
        techNotes.push(techniqueNote(t, at, exercise.timed ? length : 0.5, 1 + Math.floor(rand() * 2), false));
        if (exercise.timed) return;
        clock += 0.7;
        at = clock + delay;
      }
      if (pickSet.has(i)) {
        const path = t.kind.path;
        path.forEach((midi, k) => techNotes.push({ time: at + 0.25 * k, midi, curve: [], length: k === path.length - 1 ? length - 0.25 * k : 0.25, velocity: 0.8 }));
      } else techNotes.push(techniqueNote(t, at, length, 0, underSet.has(i)));
      if (!exercise.timed) clock += TECH_GAP;
      return;
    }
    if (wrongSet.has(i) || wrongChordSet.has(i)) {
      plucks.push(...correctPlucks(exercise, t, ideal + delay, rand, wrongSet.has(i), wrongChordSet.has(i)));
      // Timed: the wrong note takes the place of the right one. Untimed: the player tries again.
      if (exercise.timed) return;
      clock += gap;
    }
    const at = exercise.timed ? ideal + delay : clock + delay;
    plucks.push(...correctPlucks(exercise, t, at, rand, false, false, octaveSet.has(i)));
    if (!exercise.timed) clock += gap;
  });

  const last = Math.max(plucks.reduce((m, p) => Math.max(m, p.time), 0), techNotes.reduce((m, p) => Math.max(m, p.time + p.length), 0));
  const seconds = last + 1.2;
  const audio = renderPlucks(plucks, { sampleRate: SR, duration: seconds, noise: opts.noise, seed: 7 });
  if (techNotes.length) {
    const tech = renderTechniques(techNotes, { sampleRate: SR, duration: seconds, seed: 7, sustain: 4 });
    for (let i = 0; i < audio.length; i++) audio[i] += tech[i];
  }
  if (opts.kick) {
    const kick = renderKickTrack(kickBeats(exercise), exercise.bpm ?? 60, SR);
    for (let i = 0; i < kick.length && leadIn * SR + i < audio.length; i++) audio[Math.round(leadIn * SR) + i] += kick[i] * (opts.kickGain ?? KICK_VOLUME * 0.5);
  }
  const gate = new ListenGate();
  if (opts.kick === 'filtered') {
    echoKick(gate, exercise, leadIn, 0);
  }
  const det = new Detector({ sampleRate: SR, windowSize: inst.windowSize, ...pitchRange(inst) });
  // The game tells the detector which notes the exercise uses, as the real session does.
  det.setExpected(
    exercise.targets.flatMap((t) =>
      t.kind.type === 'note' ? [t.kind.midi] : t.kind.type === 'anyOf' || t.kind.type === 'chord' ? t.kind.midis : t.kind.type === 'technique' ? t.kind.path : [],
    ),
  );
  if (exercise.skill === 'techniques' || exercise.targets.some((t) => t.kind.type === 'technique')) det.setTracking(true);
  // Chords go through the spectral path, as in a GameSession: the detector checks the chord being waited for.
  const spectral = opts.spectralChords ?? true;
  const hasChords = exercise.targets.some((t) => t.kind.type === 'chord');
  const judge = new Judge(exercise, { startTime: leadIn, spectralChords: spectral && hasChords, ...opts.judge });
  let candidatesFor = -2;
  const syncCandidates = () => {
    if (!spectral || !hasChords) return;
    const idx = judge.done ? -1 : judge.currentChordIndex;
    if (idx === candidatesFor) return;
    candidatesFor = idx;
    const k = exercise.targets[idx]?.kind;
    if (k && k.type === 'chord') {
      const set = chordSet(k);
      det.setChordCandidates(set.required, set.contradicting);
    } else det.setChordCandidates([]);
  };
  syncCandidates();
  const events: DetectorEvent[] = [];
  const chunk = 128;
  for (let i = 0; i < audio.length; i += chunk) {
    const ev = gate.filter(det.process(audio.subarray(i, i + chunk)));
    events.push(...ev);
    judge.push(ev);
    judge.advance((i + chunk) / SR);
    syncCandidates();
  }
  judge.finish();
  return { summary: judge.summary(), results: judge.results(), events, seconds };
}
