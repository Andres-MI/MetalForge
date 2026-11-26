/**
 * Writes a WAV with the techniques of a Diana exercise (plucked string whose pitch moves: slide, hammer-on, pull-off, legato,
 * bend), one target every `gap` seconds after `lead` seconds of silence, to be used as the fake microphone (Diana is untimed):
 *   npx tsx scripts/make-techniques-wav.ts <out.wav> [guitar|bass4|bass5] [level] [seed] [gapSec]
 * Prints the target paths. `scripts/techniques-audio.cjs` fixes the game's seed with the same value (default 424242).
 */
import { writeFileSync } from 'node:fs';
import { generate } from '../src/exercises';
import { bendCurve, encodeWav, renderTechniques, slideCurve, stepCurve, type PitchPoint, type TechniqueNote } from '../src/synth/karplus';

const out = process.argv[2] ?? 'test-results/techniques.wav';
const instrument = (process.argv[3] ?? 'guitar') as 'guitar' | 'bass4' | 'bass5';
const level = Number(process.argv[4] ?? 3);
const seed = Number(process.argv[5] ?? 424242);
const gap = Number(process.argv[6] ?? 3);
const lead = 3;
const ex = generate('techniques', { instrument, level, seed, length: 6 });

const notes: TechniqueNote[] = ex.targets.map((t, i) => {
  const k = t.kind;
  if (k.type !== 'technique') throw new Error('technique expected');
  const cents = (n: number) => (k.path[n] - k.path[0]) * 100;
  let curve: PitchPoint[] = [];
  const kicks: TechniqueNote['kicks'] = [];
  if (k.technique === 'slide') curve = slideCurve(0.4, cents(1), 0.25);
  else if (k.technique === 'hammer') curve = stepCurve(0.5, cents(1));
  else if (k.technique === 'pull') {
    curve = stepCurve(0.5, cents(1));
    kicks.push({ t: 0.5, velocity: 0.5 });
  } else if (k.technique === 'legato') {
    for (let s = 1; s < k.path.length; s++) {
      curve.push(...stepCurve(0.4 + (s - 1) * 0.3, cents(s) - cents(s - 1), cents(s - 1)));
      if (k.path[s] < k.path[s - 1]) kicks.push({ t: 0.4 + (s - 1) * 0.3, velocity: 0.5 });
    }
  } else curve = bendCurve(0.3, (k.semitones ?? 1) * 100, 0.3, 0.5, k.release ? 0.3 : 0);
  return { time: lead + i * gap, midi: k.path[0], curve, kicks, length: gap - 0.1, velocity: 0.8 };
});
const sr = 48000;
writeFileSync(out, encodeWav(renderTechniques(notes, { sampleRate: sr, duration: lead + ex.targets.length * gap + 2, noise: 0.002, sustain: 4 }), sr));
console.log(JSON.stringify({ out, instrument, level, seed, paths: ex.targets.map((t) => (t.kind.type === 'technique' ? `${t.kind.technique}:${t.kind.path.join(',')}` : '')) }));
