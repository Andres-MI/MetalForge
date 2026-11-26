/**
 * Techniques bench (re-exported from bench-lib.ts): hammer-ons, pull-offs, slides and bends synthesised with
 * `renderTechniques` (Karplus-Strong whose delay line changes while it rings), run through the real Detector with
 * tracking on, and compared with the truth.
 *
 * Per instrument and kind: legato recall (an event with the right from/to near the change, and NO second attack),
 * false legato rate (events where none was played: two picks in a row, re-pick, vibrato, plain notes, bends and slides),
 * slides found (event with the right from/to) and bends: reached (BendFollower) with the error in cents on arrival.
 */
import { Detector, type DetectorEvent } from '../src/detection/detector';
import { BendFollower, type TrackReading } from '../src/detection/technique';
import { INSTRUMENTS, pitchRange, type InstrumentId } from '../src/model/instrument';
import { bendCurve, renderPlucks, renderTechniques, rng, slideCurve, stepCurve, type PitchPoint, type TechniqueNote } from '../src/synth/karplus';

const SR = 48000;

export type TechniqueKind = 'hammer' | 'pull' | 'series' | 'slide' | 'bend' | 'bendRelease' | 'twoPicks' | 'rePick' | 'vibrato' | 'plain';

export interface TechniqueTrial {
  kind: TechniqueKind;
  instrument: InstrumentId;
  /** Pitch of the pluck. */
  midi: number;
  /** Semitones of the move (signed). */
  semis: number;
  /** Seconds after the pluck at which the move begins. */
  at: number;
  /** Seconds the move takes (slides, bends). */
  dur: number;
  velocity: number;
  detune: number;
  noise: number;
  seed: number;
}

export interface TechniqueOutcome {
  trial: TechniqueTrial;
  /** Attacks the detector reported. */
  onsets: number;
  legatos: { from: number; to: number; time: number }[];
  slides: { from: number; to: number; time: number; cents: number }[];
  /** Legato events matching the expected steps (series: all of them in order). */
  legatoOk: boolean;
  slideOk: boolean;
  /** Bends: reached, and the median error of the hold in cents. */
  bendReached: boolean;
  bendReleased: boolean;
  bendError: number | null;
  /** Seconds from the move to the event (legato/slide) - detection latency. */
  latency: number | null;
}

const PLUCK = 0.3;
/** Seconds a string takes to fade 60 dB: a sustained guitar or bass note, longer than the default of the plain bench. */
const SUSTAIN = 4;

/** Where a trial's pitch moves: curve keys and the expected legato steps. */
function curveFor(t: TechniqueTrial): { curve: PitchPoint[]; steps: { from: number; to: number }[]; kicks: { t: number; velocity: number }[]; length: number } {
  const c = t.semis * 100;
  switch (t.kind) {
    case 'hammer':
      return { curve: stepCurve(t.at, c), steps: [{ from: t.midi, to: t.midi + t.semis }], kicks: [], length: t.at + 1.2 };
    case 'pull':
      // A pull-off plucks the string a little with the finger that leaves.
      return { curve: stepCurve(t.at, c), steps: [{ from: t.midi, to: t.midi + t.semis }], kicks: [{ t: t.at, velocity: 0.4 + 0.6 * ((t.seed % 5) / 4) }], length: t.at + 1.2 };
    case 'series': {
      // up, up, down
      const a = Math.abs(t.semis);
      const gap = 0.15;
      const curve = [...stepCurve(t.at, 100 * a), ...stepCurve(t.at + gap, 100 * a, 100 * a), ...stepCurve(t.at + 2 * gap, -100 * a, 200 * a)];
      return {
        curve,
        steps: [
          { from: t.midi, to: t.midi + a },
          { from: t.midi + a, to: t.midi + 2 * a },
          { from: t.midi + 2 * a, to: t.midi + a },
        ],
        kicks: [{ t: t.at + 2 * gap, velocity: 0.4 + 0.6 * ((t.seed % 5) / 4) }],
        length: t.at + 2 * gap + 1,
      };
    }
    case 'slide':
      return { curve: slideCurve(t.at, c, t.dur), steps: [], kicks: [], length: t.at + t.dur + 1 };
    case 'bend':
      return { curve: bendCurve(t.at, c, t.dur, 0.4), steps: [], kicks: [], length: t.at + t.dur + 1 };
    case 'bendRelease':
      return { curve: bendCurve(t.at, c, t.dur, 0.3, t.dur * 0.8), steps: [], kicks: [], length: t.at + t.dur * 2 + 1 };
    case 'vibrato': {
      const pts: PitchPoint[] = [];
      for (let k = 0; k < 40; k++) pts.push({ t: t.at + k * 0.045, cents: k % 2 ? 18 : -18 });
      return { curve: pts, steps: [], kicks: [], length: t.at + 1.8 };
    }
    default:
      return { curve: [], steps: [], kicks: [], length: 1.5 };
  }
}

export function render(t: TechniqueTrial): Float32Array {
  const duration = PLUCK + 2.6;
  if (t.kind === 'twoPicks' || t.kind === 'rePick') {
    // The second pluck is a real pick on the same string (the first note is cut): a new attack, not a legato.
    const second = t.kind === 'rePick' ? t.midi : t.midi + t.semis;
    return renderPlucks(
      [
        { time: PLUCK, midi: t.midi, string: 0, velocity: t.velocity, detune: t.detune },
        { time: PLUCK + t.at, midi: second, string: 0, velocity: t.velocity * 0.9, detune: t.detune },
      ],
      { sampleRate: SR, duration, noise: t.noise, seed: t.seed, sustain: SUSTAIN },
    );
  }
  const { curve, kicks, length } = curveFor(t);
  const note: TechniqueNote = { time: PLUCK, midi: t.midi, curve, kicks, length, velocity: t.velocity, detune: t.detune };
  return renderTechniques([note], { sampleRate: SR, duration, noise: t.noise, seed: t.seed, sustain: SUSTAIN });
}

export function runTechniqueTrial(t: TechniqueTrial, chunk = 128, trackOnsetRatio?: number): TechniqueOutcome {
  const inst = INSTRUMENTS[t.instrument];
  const audio = render(t);
  const det = new Detector({ sampleRate: SR, windowSize: inst.windowSize, ...pitchRange(inst), ...(trackOnsetRatio ? { trackOnsetRatio } : {}) });
  det.setTracking(true);
  const events: DetectorEvent[] = [];
  for (let i = 0; i < audio.length; i += chunk) events.push(...det.process(audio.subarray(i, i + chunk)));
  const { steps } = curveFor(t);
  const moveAt = PLUCK + t.at;

  // (a noisy start can report an attack before the pluck: not part of the trial)
  const onsets = events.filter((e) => e.type === 'onset' && e.time > PLUCK - 0.05).length;
  const legatos = events.flatMap((e) => (e.type === 'legato' ? [{ from: e.from, to: e.to, time: e.time }] : []));
  const slides = events.flatMap((e) => (e.type === 'slide' ? [{ from: e.from, to: e.to, time: e.time, cents: e.cents }] : []));
  const legatoOk = steps.length > 0 && legatos.length === steps.length && steps.every((s, i) => legatos[i].from === s.from && legatos[i].to === s.to) && onsets === 1;
  const slideOk = t.kind === 'slide' && slides.length === 1 && slides[0].from === t.midi && slides[0].to === t.midi + t.semis && legatos.length === 0;
  const first = events.find((e) => e.type === 'legato' || e.type === 'slide');
  const latency = first && 'emittedAt' in first ? first.emittedAt - moveAt : null;

  let bendReached = false;
  let bendReleased = false;
  let bendError: number | null = null;
  if (t.kind === 'bend' || t.kind === 'bendRelease') {
    const f = new BendFollower({ cents: t.semis * 100, release: t.kind === 'bendRelease' });
    for (const e of events) {
      if (e.type !== 'track') continue;
      const r: TrackReading = { time: e.time, midi: e.midi, clarity: e.clarity, span: e.span };
      f.push(r);
    }
    bendReached = f.state !== 'waiting';
    bendReleased = f.state === 'released';
    bendError = f.error;
  }
  return { trial: t, onsets, legatos, slides, legatoOk, slideOk, bendReached, bendReleased, bendError, latency };
}

/** Starting pitches that are playable on the instrument (string, fret 2..7) and leave room for the move. */
function startPitches(instrument: InstrumentId): number[] {
  const inst = INSTRUMENTS[instrument];
  const out: number[] = [];
  const strings = instrument === 'guitar' ? [0, 1, 2, 3, 4] : inst.openStrings.map((_, i) => i).slice(0, instrument === 'bass5' ? 5 : 4);
  for (const s of strings) for (const f of [2, 4, 7]) out.push(inst.openStrings[s] + f);
  return out;
}

export interface TechniqueBenchOptions {
  /** Trials per kind and instrument. */
  trials?: number;
  instruments?: InstrumentId[];
  /** Attack ratio while tracking (sweeps). */
  trackOnsetRatio?: number;
}

export function techniqueTrials(instrument: InstrumentId, count: number): TechniqueTrial[] {
  const rand = rng(900 + instrument.length * 7 + (instrument === 'bass5' ? 3 : 0));
  const pitches = startPitches(instrument);
  const bass = instrument !== 'guitar';
  const out: TechniqueTrial[] = [];
  const mk = (kind: TechniqueKind, i: number, semis: number, at: number, dur: number, extra: Partial<TechniqueTrial> = {}): TechniqueTrial => ({
    kind,
    instrument,
    midi: pitches[Math.floor(rand() * pitches.length)],
    semis,
    at,
    dur,
    velocity: 0.55 + 0.35 * rand(),
    detune: Math.round((rand() * 2 - 1) * 12),
    noise: i % 3 === 2 ? 0.01 : 0,
    seed: 100 + out.length,
    ...extra,
  });
  for (let i = 0; i < count; i++) {
    const at = 0.25 + 0.3 * rand();
    const sign = i % 2 ? 1 : -1;
    out.push(mk('hammer', i, 1 + (i % 3), at, 0));
    out.push(mk('pull', i, -(1 + (i % 3)), at, 0));
    out.push(mk('series', i, 1 + (i % 2), 0.2 + 0.15 * rand(), 0));
    // Slides: 2-5 frets, up and down, 0.1-0.3 s (bass slower: its notes take longer to read).
    const frets = 2 + (i % 4);
    out.push(mk('slide', i, sign * frets, at, (bass ? 0.18 : 0.1) + 0.12 * rand()));
    // Bends: a semitone or a tone (bass: only the semitone is realistic, but both are measured).
    const bendSemis = 1 + (i % 2);
    out.push(mk('bend', i, bendSemis, at, 0.15 + 0.2 * rand()));
    out.push(mk('bendRelease', i, bendSemis, 0.2 + 0.1 * rand(), 0.15 + 0.15 * rand()));
    // Traps: two picks in a row (the second a few semitones away) and the same note picked again.
    out.push(mk('twoPicks', i, sign * (1 + (i % 4)), 0.12 + 0.25 * rand(), 0));
    out.push(mk('rePick', i, 0, 0.12 + 0.25 * rand(), 0));
    out.push(mk('vibrato', i, 0, at, 0));
    out.push(mk('plain', i, 0, at, 0));
  }
  return out;
}

export interface TechniqueRow {
  instrument: InstrumentId;
  kind: TechniqueKind;
  n: number;
  /** hammer/pull/series: all steps found (and no extra attack). slide: the slide event found. bend: reached. */
  found: number;
  /** Trials in which a legato/slide event appeared where it should not (traps, plain notes, other techniques). */
  falseEvents: number;
  /** Trials with a second attack that should not exist (legato kinds) or a missing one (picks). */
  attackWrong: number;
  /** Bends: median and p95 of |error| in cents on arrival, and trials released. */
  errMedian: number;
  errP95: number;
  released: number;
  latencyMs: number;
  failures: string[];
}

export function summarizeTrials(outcomes: TechniqueOutcome[]): TechniqueRow[] {
  const groups = new Map<string, TechniqueOutcome[]>();
  for (const o of outcomes) {
    const k = `${o.trial.instrument}|${o.trial.kind}`;
    groups.set(k, [...(groups.get(k) ?? []), o]);
  }
  const rows: TechniqueRow[] = [];
  for (const [key, list] of groups) {
    const [instrument, kind] = key.split('|') as [InstrumentId, TechniqueKind];
    const legatoKind = kind === 'hammer' || kind === 'pull' || kind === 'series';
    const failures: string[] = [];
    let found = 0;
    let falseEvents = 0;
    let attackWrong = 0;
    let released = 0;
    const errs: number[] = [];
    const lats: number[] = [];
    for (const o of list) {
      const t = o.trial;
      const desc = `${kind} midi ${t.midi} ${t.semis > 0 ? '+' : ''}${t.semis} at ${t.at.toFixed(2)} dur ${t.dur.toFixed(2)}`;
      if (legatoKind) {
        if (o.legatoOk) found++;
        else failures.push(`${desc}: legatos ${JSON.stringify(o.legatos.map((l) => [l.from, l.to]))} slides ${o.slides.length} ataques ${o.onsets}`);
        if (o.onsets !== 1) attackWrong++;
        if (o.latency !== null) lats.push(o.latency * 1000);
      } else if (kind === 'slide') {
        if (o.slideOk) found++;
        else failures.push(`${desc}: slides ${JSON.stringify(o.slides.map((l) => [l.from, l.to]))} legatos ${o.legatos.length}`);
        if (o.legatos.length) falseEvents++;
        if (o.latency !== null) lats.push(o.latency * 1000);
      } else if (kind === 'bend' || kind === 'bendRelease') {
        if (o.bendReached) {
          found++;
          errs.push(Math.abs(o.bendError ?? 0));
        } else failures.push(`${desc}: no llegó`);
        if (o.bendReleased) released++;
        if (o.legatos.length) falseEvents++;
      } else {
        // twoPicks / rePick / vibrato / plain: no legato at all; the picks must be two attacks
        if (o.legatos.length) {
          falseEvents++;
          failures.push(`${desc}: legato falso ${JSON.stringify(o.legatos.map((l) => [l.from, l.to]))}`);
        } else found++;
        const wantOnsets = kind === 'twoPicks' || kind === 'rePick' ? 2 : 1;
        if (o.onsets !== wantOnsets) attackWrong++;
      }
    }
    errs.sort((a, b) => a - b);
    lats.sort((a, b) => a - b);
    rows.push({
      instrument,
      kind,
      n: list.length,
      found,
      falseEvents,
      attackWrong,
      errMedian: errs.length ? errs[Math.floor(errs.length / 2)] : NaN,
      errP95: errs.length ? errs[Math.min(errs.length - 1, Math.floor(errs.length * 0.95))] : NaN,
      released,
      latencyMs: lats.length ? lats[Math.floor(lats.length / 2)] : NaN,
      failures,
    });
  }
  return rows;
}

export function runTechniqueBench(opts: TechniqueBenchOptions = {}): { rows: TechniqueRow[]; outcomes: TechniqueOutcome[] } {
  const outcomes: TechniqueOutcome[] = [];
  for (const instrument of opts.instruments ?? (['guitar', 'bass4', 'bass5'] as InstrumentId[])) {
    for (const t of techniqueTrials(instrument, opts.trials ?? 12)) outcomes.push(runTechniqueTrial(t, 128, opts.trackOnsetRatio));
  }
  return { rows: summarizeTrials(outcomes), outcomes };
}
