/**
 * Playing a phrase of the ear games (Eco, Contraseña) with the plucked-string synth (src/synth/karplus.ts). `phraseTiming`
 * is pure and tested; `playPhrase` renders it, sends it to the game's AudioContext and closes the session's ListenGate for
 * as long as it sounds (plus the output latency and the 300 ms tail), so the microphone never judges the game's own speakers.
 */
import { renderPlucks, type PluckedNote } from '../../synth/karplus';
import { gateSound, type Listener } from '../listenGate';
import { playBuffer } from '../scales/backing';

export interface PhraseNote {
  midi: number;
  /** How long the note is held, in beats. */
  beats: number;
}

/** Silence before the first note and the time the last note rings after its length. */
export const PHRASE_LEAD = 0.05;
export const PHRASE_RING = 0.35;

export interface PhraseTiming {
  /** Seconds of each note from the start of the sound. */
  starts: number[];
  /** Seconds of the whole sound (the last note rings a little after its length). */
  sound: number;
}

export function phraseTiming(notes: readonly PhraseNote[], bpm: number): PhraseTiming {
  const spb = 60 / bpm;
  const starts: number[] = [];
  let t = PHRASE_LEAD;
  for (const n of notes) {
    starts.push(t);
    t += n.beats * spb;
  }
  return { starts, sound: t + PHRASE_RING };
}

/** The samples of a phrase: one voice, every note cuts the previous one (a sung line, not a chord). */
export function renderPhrase(notes: readonly PhraseNote[], bpm: number, sampleRate: number): Float32Array {
  const timing = phraseTiming(notes, bpm);
  const plucks: PluckedNote[] = notes.map((n, i) => ({ time: timing.starts[i], midi: n.midi, string: 0, velocity: 0.8 }));
  return renderPlucks(plucks, { sampleRate, duration: timing.sound, sustain: 1.0 });
}

const cache = new Map<string, Float32Array>();

export interface PhraseSound {
  /** Seconds the phrase sounds. */
  sound: number;
  /** Input time (context seconds) at which the gate opens again: the player's turn starts. */
  opensAt: number;
  /** Seconds from the start of the sound of each note, to draw along. */
  starts: number[];
  stop(): void;
}

/**
 * Plays `notes` now. `context` is the game's AudioContext (null with the fake input: nothing sounds, but the gate still
 * closes, in virtual time). `listener` is the session whose gate is closed meanwhile.
 */
export function playPhrase(listener: Listener, notes: readonly PhraseNote[], bpm: number, context: AudioContext | null): PhraseSound {
  const timing = phraseTiming(notes, bpm);
  const opensAt = gateSound(listener, timing.sound);
  let stop = () => {};
  if (context) {
    try {
      const key = `${bpm}|${context.sampleRate}|${notes.map((n) => `${n.midi}:${n.beats}`).join(',')}`;
      let samples = cache.get(key);
      if (!samples) {
        samples = renderPhrase(notes, bpm, context.sampleRate);
        cache.set(key, samples);
        if (cache.size > 64) cache.delete(cache.keys().next().value!);
      }
      stop = playBuffer(context, samples, context.currentTime, 0.7).stop;
    } catch {
      // No audio output: the phrase just does not sound (the gate still closes).
    }
  }
  return { sound: timing.sound, opensAt, starts: timing.starts, stop };
}
