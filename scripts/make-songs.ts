/**
 * Writes the invented songs the browser scripts load (nothing here is a real song and no Guitar Pro file is versioned):
 *   faro.gp   guitar + bass, three named sections, a hammer-on, a slide, a power chord, a bend, a tempo change
 *   dropd.gp  a guitar tuned drop D with low notes a standard guitar cannot play (the tuning warning)
 *   drums.gp  only drums (no track can be offered: a clear message)
 *   roto.gp   bytes that are not a Guitar Pro file (the error message)
 * Usage: npx tsx scripts/make-songs.ts <outdir>
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { exportGp, readTex } from '../src/songs/read';

export const FARO = `
\\title "Faro" \\artist "Prueba Uno" \\tempo 100 \\tuning (e4 b3 g3 d3 a2 e2) \\instrument 29
\\track "Guitarra" \\staff{tabs} \\ts 4 4
\\section "Intro" :4 0.6 3.6 5.6 3.6 | :4 0.5 2.5 4.5 2.5 | :4 0.4 2.4 4.4 2.4 | :4 0.5 2.5 3.5 5.5 |
\\section "Verso" :8 0.6 0.6 3.6 0.6 5.6 0.6 3.6 0.6 | :8 0.5 0.5 2.5 0.5 4.5 0.5 2.5 0.5 | :4 0.4 2.4{h} 4.4 2.4 | :4 0.5 3.5{sl} 5.5 3.5 |
\\section "Estribillo" \\tempo 110 :2 (0.6 2.5){ch "E5"} (2.5 2.4){ch "A5"} | :2 (2.5 2.4 2.3) (0.6 2.5) | :2 3.3{b (0 4)} r | :1 (0.6 2.5 2.4 1.3) |
\\track "Bajo" \\staff{tabs} \\tuning (g2 d2 a1 e1) \\instrument 33 \\ts 4 4
:8 0.4 0.4 3.4 0.4 5.4 0.4 3.4 0.4 | :8 0.3 0.3 2.3 0.3 4.3 0.3 2.3 0.3 | :4 0.4 3.4 5.4 3.4 | :4 0.3 2.3 4.3 2.3 |
:4 0.4 0.4 3.4 5.4 | :4 0.3 0.3 2.3 4.3 | :4 5.4{sl} 7.4 5.4 3.4 | :4 0.3 2.3 0.3 r |
:2 0.4 0.4 | :2 0.3 0.3 | :2 0.4 r | :1 0.4 |
\\track "Bateria" \\instrument percussion \\staff{score} :4 42 38 36 38 |
`;

export const DROPD = `
\\title "Grave" \\artist "Prueba Dos" \\tempo 90 \\tuning (e4 b3 g3 d3 a2 d2) \\instrument 30
\\track "Guitarra drop D" \\staff{tabs} \\ts 4 4
\\section "Riff" :4 0.6 0.6 3.6 0.6 | :4 0.6 0.6 5.6 0.6 | :4 2.5 2.5 3.4 2.5 | :4 0.6 0.6 0.6 0.6 |
\\section "Salida" :4 0.5 2.5 4.5 2.5 | :4 0.6 3.6 5.6 3.6 | :4 0.4 2.4 4.4 2.4 | :1 0.6 |
`;

export const DRUMS = `\\title "Solo bateria" \\tempo 120 \\track "Bateria" \\instrument percussion \\staff{score} \\ts 4 4 :4 42 38 36 38 | :4 42 38 36 38 |`;

if (process.argv[1] && /make-songs\.ts$/.test(process.argv[1])) {
  const out = process.argv[2];
  if (!out) throw new Error('uso: npx tsx scripts/make-songs.ts <carpeta>');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'faro.gp'), exportGp(readTex(FARO).score));
  writeFileSync(join(out, 'dropd.gp'), exportGp(readTex(DROPD).score));
  writeFileSync(join(out, 'drums.gp'), exportGp(readTex(DRUMS).score));
  writeFileSync(join(out, 'roto.gp'), 'esto no es un archivo de guitar pro, solo texto');
  console.log(`songs written to ${out}`);
}
