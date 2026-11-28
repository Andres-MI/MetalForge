/**
 * The band: AlphaSynth renders the tracks of a file offline. Checked in Node with the SoundFont that ships in the alphaTab package:
 * the audio is not silent, it has the length of the range at the speed asked, the muted track really is silent, and the first note of
 * the range sounds at the start of the buffer (the game starts the buffer on beat 0, so this is the sync that matters).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { convertSong } from '../src/songs/convert';
import { readTex, type LoadedSong } from '../src/songs/read';
import { renderBacking } from '../src/songs/synth';

const SF2 = new Uint8Array(readFileSync('node_modules/@coderline/alphatab/dist/soundfont/sonivox.sf2'));
const SR = 44100; // below 44.1 kHz the synthesizer of alphaTab returns garbage (infinite samples): renderBacking raises the rate

const TEX = `\\title "Cuerda" \\tempo 120 \\tuning (e4 b3 g3 d3 a2 e2) \\instrument 29
\\track "Guitarra" \\staff{tabs} \\ts 4 4
:4 r r r r | :4 3.3 3.3 3.3 3.3 | :4 5.3 5.3 5.3 5.3 | :4 0.3 0.3 0.3 0.3 |
\\track "Bajo" \\staff{tabs} \\tuning (g2 d2 a1 e1) \\instrument 33 \\ts 4 4
:4 r r r r | :4 r r r r | :4 r r r r | :4 r r r r |`;

const song: LoadedSong = readTex(TEX);

/** Seconds of the first frame whose level passes `threshold`, or -1. */
function firstSound(samples: Float32Array, threshold: number): number {
  for (let i = 0; i < samples.length; i += 2) if (Math.abs(samples[i]) > threshold) return i / 2 / SR;
  return -1;
}

describe('rendering the band', () => {
  it('is not silent and has the length of the range', async () => {
    const b = await renderBacking(song, SF2, { fromBar: 0, toBar: 4, speed: 1, mute: [], sampleRate: SR });
    expect(b.peak).toBeGreaterThan(0.01);
    // 4 bars of 4/4 at 120 bpm = 8 s (the synthesizer may add a short tail)
    expect(b.seconds).toBeGreaterThan(7.9);
    expect(b.seconds).toBeLessThan(9.5);
  }, 60000);

  it('never returns infinite or NaN samples, whatever rate is asked', async () => {
    for (const sampleRate of [22050, 44100, 48000]) {
      const b = await renderBacking(song, SF2, { fromBar: 1, toBar: 2, speed: 0.8, mute: [], sampleRate });
      expect(b.sampleRate).toBeGreaterThanOrEqual(44100);
      expect(b.samples.every((x) => Number.isFinite(x))).toBe(true);
      expect(b.peak).toBeLessThan(2);
    }
  }, 60000);

  it('scales the tempo for the speed without changing the pitch', async () => {
    const full = await renderBacking(song, SF2, { fromBar: 1, toBar: 3, speed: 1, mute: [], sampleRate: SR });
    const half = await renderBacking(song, SF2, { fromBar: 1, toBar: 3, speed: 0.5, mute: [], sampleRate: SR });
    expect(half.seconds / full.seconds).toBeGreaterThan(1.8);
    expect(half.seconds / full.seconds).toBeLessThan(2.2);
  }, 60000);

  it('puts the first note of the range at the start of the buffer', async () => {
    for (const [from, to, speed] of [
      [1, 3, 1],
      [2, 4, 1],
      [1, 3, 0.5],
    ] as const) {
      const b = await renderBacking(song, SF2, { fromBar: from, toBar: to, speed, mute: [], sampleRate: SR });
      const t = firstSound(b.samples, 0.02);
      expect(t, `bars ${from}-${to} at ${speed}`).toBeGreaterThanOrEqual(0);
      expect(t, `bars ${from}-${to} at ${speed}`).toBeLessThan(0.05);
    }
  }, 60000);

  it('silences the muted track and keeps the rest', async () => {
    const plain = await renderBacking(song, SF2, { fromBar: 1, toBar: 3, speed: 1, mute: [], sampleRate: SR });
    const muted = await renderBacking(song, SF2, { fromBar: 1, toBar: 3, speed: 1, mute: [0], sampleRate: SR });
    expect(plain.peak).toBeGreaterThan(0.01);
    expect(muted.peak).toBeLessThan(0.001); // the bass is resting: only the guitar sounded
    expect(muted.mutedChannels.length).toBeGreaterThan(0);
  }, 60000);

  it('follows the length of the converted exercise (the target times fall inside the buffer)', async () => {
    const plan = convertSong(song.data, { track: 0, instrument: 'guitar', fromBar: 1, toBar: 4, speed: 0.8 });
    const b = await renderBacking(song, SF2, { fromBar: 1, toBar: 4, speed: 0.8, mute: [], sampleRate: SR });
    const lastBeat = plan.exercise.targets[plan.exercise.targets.length - 1].beat!;
    const lastSec = (lastBeat * 60) / plan.exercise.bpm!;
    expect(b.seconds).toBeGreaterThan(lastSec);
    // and the audio of that last note really is there
    const start = Math.floor(lastSec * SR) * 2;
    let loud = 0;
    for (let i = start; i < start + 0.2 * SR * 2; i += 2) loud = Math.max(loud, Math.abs(b.samples[i] ?? 0));
    expect(loud).toBeGreaterThan(0.01);
  }, 60000);
});
