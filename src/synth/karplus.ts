/**
 * Plucked-string synthesis (Karplus-Strong with fractional delay). Used to build test audio for the
 * detector and, in the game, to play examples the player should imitate.
 */
import { midiToFreq } from '../model/instrument';

export interface PluckedNote {
  /** Seconds. */
  time: number;
  midi: number;
  /** Notes sharing a string cut each other off; notes on different strings ring together. */
  string: number;
  /** Cents of detuning, to imitate a guitar that is slightly out of tune. */
  detune?: number;
  velocity?: number;
}

/** Deterministic pseudo-random generator so fixtures are reproducible. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface RenderOptions {
  sampleRate: number;
  duration: number;
  /** RMS of added white noise (0 = clean). */
  noise?: number;
  seed?: number;
  /** Seconds a note takes to fade to silence, roughly. */
  sustain?: number;
}

export function renderPlucks(notes: PluckedNote[], opts: RenderOptions): Float32Array {
  const { sampleRate, duration } = opts;
  const rand = rng(opts.seed ?? 1);
  const out = new Float32Array(Math.ceil(duration * sampleRate));
  const sorted = [...notes].sort((a, b) => a.time - b.time);

  sorted.forEach((note, idx) => {
    const startSample = Math.round(note.time * sampleRate);
    // The string keeps ringing until the next note on the same string, or until the end.
    const next = sorted.slice(idx + 1).find((n) => n.string === note.string);
    const endSample = Math.min(out.length, next ? Math.round(next.time * sampleRate) : out.length);
    const freq = midiToFreq(note.midi) * Math.pow(2, (note.detune ?? 0) / 1200);
    const period = sampleRate / freq - 0.5; // the averaging filter adds half a sample of delay
    const n = Math.floor(period);
    const frac = period - n;
    const size = n + 2;
    const line = new Float32Array(size);
    const vel = note.velocity ?? 0.8;
    // Excitation: noise burst, lightly low-passed so it sounds like a pick rather than a hiss.
    let lp = 0;
    for (let i = 0; i < size; i++) {
      lp = 0.5 * lp + 0.5 * (rand() * 2 - 1);
      line[i] = lp * vel;
    }
    // Per-period loss chosen so the note fades over `sustain` seconds regardless of pitch.
    const decay = Math.pow(0.001, 1 / ((opts.sustain ?? 2.5) * freq));
    let w = 0;
    let prev = 0;
    for (let s = startSample; s < endSample; s++) {
      const r1 = line[(w + size - n) % size];
      const r2 = line[(w + size - n - 1) % size];
      const y = (1 - frac) * r1 + frac * r2;
      const filtered = decay * 0.5 * (y + prev);
      prev = y;
      line[w] = filtered;
      w = (w + 1) % size;
      out[s] += y;
    }
  });

  const noise = opts.noise ?? 0;
  if (noise > 0) {
    for (let i = 0; i < out.length; i++) out[i] += (rand() * 2 - 1) * noise * Math.SQRT2 * 1.2247;
  }
  // Leave headroom: several strings ringing together must not clip.
  let peak = 0;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0.95) for (let i = 0; i < out.length; i++) out[i] *= 0.95 / peak;
  return out;
}

/** 16-bit mono WAV. */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(bytes.buffer);
  const str = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF');
  v.setUint32(4, 36 + samples.length * 2, true);
  str(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, Math.round(s * 32767), true);
  }
  return bytes;
}

// ---------------------------------------------------------------------------------------------------------------------
// Techniques: one string whose pitch moves after the pluck (slide, bend, hammer-on, pull-off).
// ---------------------------------------------------------------------------------------------------------------------

/** A key of a pitch curve: seconds after the pluck and cents relative to the plucked pitch. Linear in between. */
export interface PitchPoint {
  t: number;
  cents: number;
}

export interface TechniqueNote {
  /** Seconds of the pluck. */
  time: number;
  /** Pitch at the pluck. */
  midi: number;
  /** Pitch curve after the pluck (keys sorted by `t`); the first key is implicitly `{ t: 0, cents: 0 }`. */
  curve: PitchPoint[];
  /** Seconds the note rings. */
  length: number;
  velocity?: number;
  /** Small re-excitations at `t` seconds after the pluck (a pull-off plucks a little), `velocity` = share of the string's current amplitude. */
  kicks?: { t: number; velocity: number }[];
  detune?: number;
}

/** Slide: glides `cents` over `dur` seconds starting `at` seconds after the pluck. */
export function slideCurve(at: number, cents: number, dur: number, from = 0): PitchPoint[] {
  return [
    { t: at, cents: from },
    { t: at + dur, cents: from + cents },
  ];
}

/** Hammer-on / pull-off: the pitch changes at once (a millisecond ramp) `at` seconds after the pluck. */
export function stepCurve(at: number, cents: number, from = 0): PitchPoint[] {
  return [
    { t: at, cents: from },
    { t: at + 0.001, cents: from + cents },
  ];
}

/** Bend: up `cents` over `dur`, hold `hold`, and optionally release back over `releaseDur`. */
export function bendCurve(at: number, cents: number, dur: number, hold = 0.3, releaseDur = 0): PitchPoint[] {
  const pts: PitchPoint[] = [
    { t: at, cents: 0 },
    { t: at + dur, cents },
    { t: at + dur + hold, cents },
  ];
  if (releaseDur > 0) pts.push({ t: at + dur + hold + releaseDur, cents: 0 });
  return pts;
}

function curveCents(curve: PitchPoint[], t: number): number {
  if (!curve.length || t <= curve[0].t) return curve.length && t >= curve[0].t ? curve[0].cents : 0;
  for (let i = 1; i < curve.length; i++) {
    if (t <= curve[i].t) {
      const a = curve[i - 1];
      const b = curve[i];
      return b.t === a.t ? b.cents : a.cents + ((b.cents - a.cents) * (t - a.t)) / (b.t - a.t);
    }
  }
  return curve[curve.length - 1].cents;
}

/**
 * Renders notes whose pitch follows a curve: the Karplus-Strong delay line changes length while it rings (no new
 * excitation: a slide is a gliding delay, a hammer-on is a delay that shortens at once, a bend a slow shortening).
 * Different notes of the list ring on separate lines and add up; each note is rendered alone for `length` seconds.
 */
export function renderTechniques(notes: TechniqueNote[], opts: RenderOptions): Float32Array {
  const { sampleRate, duration } = opts;
  const rand = rng(opts.seed ?? 1);
  const out = new Float32Array(Math.ceil(duration * sampleRate));
  for (const note of notes) {
    const base = midiToFreq(note.midi) * Math.pow(2, (note.detune ?? 0) / 1200);
    const start = Math.round(note.time * sampleRate);
    const end = Math.min(out.length, start + Math.round(note.length * sampleRate));
    const minFreq = base * Math.pow(2, Math.min(0, ...note.curve.map((p) => p.cents)) / 1200 - 0.02);
    const size = Math.ceil(sampleRate / minFreq) + 8;
    const line = new Float32Array(size);
    const n0 = sampleRate / base - 0.5;
    const len0 = Math.floor(n0);
    const vel = note.velocity ?? 0.8;
    let lp = 0;
    // The line holds the last `size` samples: the excitation fills the first period before the write head.
    for (let i = 0; i < len0 + 2; i++) {
      lp = 0.5 * lp + 0.5 * (rand() * 2 - 1);
      line[(size - len0 - 2 + i) % size] = lp * vel;
    }
    const kicks = (note.kicks ?? []).map((k) => ({ at: Math.round(k.t * sampleRate), v: k.velocity, left: Math.round(0.004 * sampleRate) }));
    let w = 0;
    let prev = 0;
    let env = 0;
    let dcIn = 0;
    let dcOut = 0;
    for (let s = start; s < end; s++) {
      const rel = (s - start) / sampleRate;
      const f = base * Math.pow(2, curveCents(note.curve, rel) / 1200);
      const delay = Math.min(size - 3, sampleRate / f - 0.5);
      const pos = w - delay;
      const i0 = Math.floor(pos);
      const frac = pos - i0;
      const a = line[((i0 % size) + size) % size];
      const b = line[(((i0 + 1) % size) + size) % size];
      const y = (1 - frac) * a + frac * b;
      const decay = Math.pow(0.001, 1 / ((opts.sustain ?? 2.5) * f));
      let v = decay * 0.5 * (y + prev);
      prev = y;
      env = Math.max(Math.abs(y), env * 0.9998);
      for (const k of kicks) {
        // Relative to what the string is doing: a finger that leaves plucks in proportion to the motion it takes.
        if (s - start >= k.at && k.left > 0) {
          v += (rand() * 2 - 1) * k.v * env;
          k.left--;
        }
      }
      // A string has no DC: a spliced waveform (hammer-on) would otherwise keep a constant offset in the loop for ever.
      const hp = v - dcIn + 0.999 * dcOut;
      dcIn = v;
      dcOut = hp;
      line[w] = hp;
      w = (w + 1) % size;
      out[s] += y;
    }
  }
  const noise = opts.noise ?? 0;
  if (noise > 0) for (let i = 0; i < out.length; i++) out[i] += (rand() * 2 - 1) * noise * Math.SQRT2 * 1.2247;
  let peak = 0;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0.95) for (let i = 0; i < out.length; i++) out[i] *= 0.95 / peak;
  return out;
}
