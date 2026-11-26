/**
 * The kick drum of the bass games (Compás and Concierto on a bass): synthesized here, nothing sampled. A sine that falls from
 * ~140 Hz to ~52 Hz with a fast decay and a short click at the start. Pure: samples in, samples out; `playBuffer` of
 * game/scales/backing.ts sends them to Web Audio. Keep the volume low and play with headphones: the microphone also hears it.
 */
import { rng } from '../../synth/karplus';

export const KICK_SECONDS = 0.24;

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
