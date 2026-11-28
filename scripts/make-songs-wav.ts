/**
 * Writes a WAV with the notes of the first four bars (section "Intro") of the guitar track of the invented song Faro, plucked-string
 * synth, to be the fake microphone of `scripts/songs-audio.cjs` (real AudioContext, real detector, real band playback):
 *   npx tsx scripts/make-songs-wav.ts <out.wav> [guitar|bass4|bass5] [leadSec]
 * The WAV starts when the game opens the capture, not on beat 0: `leadSec` (default 0.02) is the seconds between the count-in's end and the first note: the capture opens right when the session starts
 * (measured: the capture and the clock start together, so beat 0 is the count-in after the WAV starts).
 */
import { writeFileSync } from 'node:fs';
import { convertSong } from '../src/songs/convert';
import { readTex } from '../src/songs/read';
import { encodeWav, renderPlucks } from '../src/synth/karplus';
import { FARO } from './make-songs';

const out = process.argv[2] ?? 'test-results/songs.wav';
const instrument = (process.argv[3] ?? 'guitar') as 'guitar' | 'bass4' | 'bass5';
const lead = Number(process.argv[4] ?? 0.02);
const song = readTex(FARO);
const track = instrument === 'guitar' ? 0 : 1;
const plan = convertSong(song.data, { track, instrument, fromBar: 0, toBar: 4 });
const bpm = plan.exercise.bpm ?? 100;
const countIn = 0.15 + (4 * 60) / bpm;
const notes = plan.exercise.targets.map((t) => {
  if (t.kind.type !== 'note') throw new Error('the intro has only single notes');
  return { time: lead + countIn + ((t.beat ?? 0) * 60) / bpm, midi: t.kind.midi, string: t.kind.pos?.string ?? 0 };
});
const sr = 48000;
const seconds = lead + countIn + (plan.bars[plan.bars.length - 1].endBeat * 60) / bpm + 2;
writeFileSync(out, encodeWav(renderPlucks(notes, { sampleRate: sr, duration: seconds, noise: 0.002, sustain: 1.2 }), sr));
console.log(JSON.stringify({ out, instrument, targets: notes.length, seconds: Math.round(seconds * 10) / 10 }));
