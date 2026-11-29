/**
 * The kick drum of the bass games (Compás and Concierto on a bass): synthesized here, nothing sampled. A sine that falls from
 * ~140 Hz to ~52 Hz with a fast decay and a short click at the start. Pure: samples in, samples out; `playBuffer` of
 * game/scales/backing.ts sends them to Web Audio. Keep the volume low and play with headphones: the microphone also hears it.
 */
import type { DetectorEvent } from '../../detection/detector';
import { rng } from '../../synth/karplus';
import type { Exercise } from '../../model/exercise';
import type { ListenGate } from '../listenGate';
import { kickBeats } from './pattern';

export const KICK_SECONDS = 0.24;
/** Output volume of the kick (0..1) in compas.ts and concierto.ts. Lower than the first 0.45: when it reaches the microphone near the player's own note the detector loses that note (see tests/course-audit.test.ts). */
export const KICK_VOLUME = 0.35;

export function renderKick(sampleRate: number): Float32Array {
  const n = Math.round(KICK_SECONDS * sampleRate);
  const out = new Float32Array(n);
  const r = rng(11);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const freq = 52 + 90 * Math.exp(-t * 38);
    phase += (2 * Math.PI * freq) / sampleRate;
    const body = Math.sin(phase) * Math.exp(-t * 14);
    const click = t < 0.004 ? (r() * 2 - 1) * (1 - t / 0.004) * 0.5 : 0;
    out[i] = Math.max(-1, Math.min(1, 0.9 * body + click));
  }
  return out;
}

/** One buffer with a kick at each of `beats` (beat 0 = the start of the buffer) at `bpm`. */
export function renderKickTrack(beats: readonly number[], bpm: number, sampleRate: number): Float32Array {
  const kick = renderKick(sampleRate);
  const spb = 60 / bpm;
  const last = beats.reduce((m, b) => Math.max(m, b), 0);
  const out = new Float32Array(Math.ceil((last * spb + KICK_SECONDS + 0.1) * sampleRate));
  for (const b of beats) {
    const at = Math.round(b * spb * sampleRate);
    for (let i = 0; i < kick.length && at + i < out.length; i++) out[at + i] += kick[i];
  }
  return out;
}

/**
 * MIDI note the detector reports for the kick (a sine sweeping 142 -> 52 Hz is heard as ~57 Hz = A#1): measured with the real detector in
 * tests/course-audit.test.ts. No bass chord note of the strumming exercises is this one (E 28/35/40, A 33/40/45, D 38/45/50, G 43...).
 */
export const KICK_MIDI = 34;
/** Seconds before / after a kick's start in which the detector may report it as a note. */
const KICK_BEFORE = 0.04;
const KICK_AFTER = 0.2;

/**
 * Registers the kick drum in the session's gate so that the microphone does not take it for the player. The gate stays OPEN (the player
 * plays over the kick on beats 1 and 3: `deafen` would eat those notes): in each kick's span only the note events with the kick's own pitch
 * are dropped, and only when that pitch is not one the exercise expects (the notes of `ex`). A note the player really plays at the
 * same time keeps its own pitch and reaches the judge. `latency` = output latency (the kick reaches the microphone that much later).
 */
export function echoKick(gate: ListenGate, ex: Exercise, beat0Time: number, latency: number): void {
  const expected = ex.targets.flatMap((t) => (t.kind.type === 'note' ? [t.kind.midi] : []));
  if (expected.includes(KICK_MIDI)) return;
  const spb = 60 / (ex.bpm ?? 60);
  const isKick = (e: DetectorEvent) => e.type === 'note' && e.midi === KICK_MIDI;
  for (const b of kickBeats(ex)) {
    const at = beat0Time + b * spb + latency;
    gate.echo(at - KICK_BEFORE, at + KICK_AFTER, isKick);
  }
}
