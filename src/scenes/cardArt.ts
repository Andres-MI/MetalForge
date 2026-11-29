/**
 * Mini drawings of the Preparación card (src/course/cards.ts, art 'chordbox' | 'tab' | 'rhythm'): a chord box (or the closed
 * root-fifth-octave shape of the bass), a tablature line and a bar of 4/4 with quarters, eighths and a rest.
 * Each draws into the right-hand column of the card (x from `ART_X`) and returns what to destroy.
 */
import type Phaser from 'phaser';
import { drawText } from '../art/text';
import type { CardArt, Family } from '../course/cards';
import { paletteInt, type PaletteKey } from '../ui/palette';
import { drawChordBox } from './chordsDraw';
import { stringKey } from './fretsDraw';

/** Left edge of the drawing column and its width. */
export const ART_X = 196;
export const ART_W = 112;

type Destroyable = { destroy(): void };

const HEAD = ['.###.', '#####', '#####', '.###.'];
const REST = ['.###.', '..##.', '...#.', '..##.', '.##..', '..#..', '.##..', '...#.', '..##.'];

function bitmap(g: Phaser.GameObjects.Graphics, rows: readonly string[], x: number, y: number, color: PaletteKey): void {
  g.fillStyle(paletteInt(color), 1);
  rows.forEach((row, j) => {
    for (let i = 0; i < row.length; i++) if (row[i] === '#') g.fillRect(x + i, y + j, 1, 1);
  });
}

/** Chord box of Em (guitar) or the closed root-fifth-octave shape on A (bass: A open, E and A at the second fret). */
function chordbox(scene: Phaser.Scene, family: Family): Destroyable[] {
  if (family === 'guitar') {
    const box = drawChordBox(scene, 'Em', ART_X + 24, 50, { sx: 12, sy: 11, labels: true, depth: 4 });
    const cap = drawText(scene, ART_X + ART_W / 2, 124, 'Mi menor (Em)', { color: 'dim', align: 'center' });
    const cap2 = drawText(scene, ART_X + ART_W / 2, 135, 'puntos = dedos', { color: 'dim', align: 'center' });
    return [box, cap, cap2];
  }
  const sx = 14;
  const sy = 12;
  const x = ART_X + 28;
  const y = 52;
  const g = scene.add.graphics().setDepth(4);
  g.fillStyle(paletteInt('abyss'), 0.75).fillRect(x - 12, y - 18, 3 * sx + 24, 4 * sy + 36);
  g.fillStyle(paletteInt('foam'), 1).fillRect(x - 1, y - 1, 3 * sx + 3, 3);
  for (let k = 1; k <= 4; k++) g.fillStyle(paletteInt('dim'), 0.9).fillRect(x, y + k * sy, 3 * sx + 1, 1);
  for (let s = 0; s < 4; s++) g.fillStyle(paletteInt(stringKey(s)), 0.95).fillRect(x + s * sx, y, 1, 4 * sy);
  // Root: A string open ("o"); fifth and octave at fret 2 of the next two strings.
  g.lineStyle(1, paletteInt(stringKey(1)), 1).strokeCircle(x + sx + 0.5, y - 6.5, 3);
  const texts: Destroyable[] = [];
  for (const s of [2, 3]) {
    const cy = y + Math.round(1.5 * sy);
    g.fillStyle(paletteInt('abyss'), 1).fillCircle(x + s * sx + 0.5, cy + 0.5, 6);
    g.fillStyle(paletteInt(stringKey(s)), 1).fillCircle(x + s * sx + 0.5, cy + 0.5, 5);
  }
  texts.push(drawText(scene, x + sx, y - 17, 'raíz', { color: 'foam', align: 'center', depth: 5 }));
  texts.push(drawText(scene, x + 2 * sx, y + 4 * sy + 5, '5', { color: 'foam', align: 'center', depth: 5 }));
  texts.push(drawText(scene, x + 3 * sx, y + 4 * sy + 5, '8', { color: 'foam', align: 'center', depth: 5 }));
  texts.push(drawText(scene, x - 9, y + Math.round(1.5 * sy) - 3, '2', { color: 'dim', align: 'right', depth: 5 }));
  texts.push(drawText(scene, ART_X + ART_W / 2, 135, 'Ejemplo: La', { color: 'dim', align: 'center' }));
  texts.push(drawText(scene, ART_X + ART_W / 2, 146, '5 quinta, 8 octava', { color: 'dim', align: 'center' }));
  return [g, ...texts];
}

/** A tablature line: the top line is the highest string, the number is the fret. */
function tab(scene: Phaser.Scene, family: Family, strings: number): Destroyable[] {
  const n = family === 'guitar' ? 6 : Math.min(5, Math.max(4, strings));
  const gap = n === 6 ? 9 : 11;
  const top = 56;
  const left = ART_X + 4;
  const right = ART_X + ART_W - 4;
  const g = scene.add.graphics().setDepth(4);
  g.fillStyle(paletteInt('abyss'), 0.75).fillRect(left - 6, top - 14, right - left + 12, (n - 1) * gap + 52);
  const texts: Destroyable[] = [];
  const yOf = (stringIdx: number) => top + (n - 1 - stringIdx) * gap;
  for (let s = 0; s < n; s++) g.fillStyle(paletteInt(stringKey(s)), 0.9).fillRect(left, yOf(s), right - left, 1);
  // Four notes: the open lowest string, then the 2nd, 3rd and 2nd strings at the second fret (a bit of E minor).
  const notes: [number, number][] = [[0, 0], [1, 2], [2, 2], [3, 0]];
  notes.forEach(([s, fret], i) => {
    const x = left + 14 + i * 24;
    g.fillStyle(paletteInt('abyss'), 1).fillRect(x - 4, yOf(s) - 4, 9, 9);
    texts.push(drawText(scene, x, yOf(s) - 3, String(fret), { color: 'foam', align: 'center', depth: 6 }));
  });
  texts.push(drawText(scene, left + 2, top - 10, 'aguda', { color: 'dim', depth: 6 }));
  texts.push(drawText(scene, left + 2, yOf(0) + 7, 'grave', { color: 'dim', depth: 6 }));
  texts.push(drawText(scene, ART_X + ART_W / 2, yOf(0) + 22, '0 = cuerda al aire', { color: 'dim', align: 'center', depth: 6 }));
  return [g, ...texts];
}

/** A bar of 4/4: the count, four quarters, and eighths with a quarter rest. */
function rhythm(scene: Phaser.Scene): Destroyable[] {
  const g = scene.add.graphics().setDepth(4);
  g.fillStyle(paletteInt('abyss'), 0.75).fillRect(ART_X - 4, 30, ART_W + 8, 112);
  const texts: Destroyable[] = [];
  const x0 = ART_X + 10;
  const step = 26;
  const beat = (i: number) => x0 + i * step;
  for (let i = 0; i < 4; i++) texts.push(drawText(scene, beat(i) + 2, 36, String(i + 1), { color: 'cyan', align: 'center', depth: 6 }));
  const note = (x: number, y: number, color: PaletteKey = 'foam'): void => {
    bitmap(g, HEAD, x, y + 11, color);
    g.fillStyle(paletteInt(color), 1).fillRect(x + 4, y - 1, 1, 13);
  };
  // Row 1: four quarters.
  const row1 = 54;
  for (let i = 0; i < 4; i++) note(beat(i), row1, 'cyan');
  texts.push(drawText(scene, ART_X + ART_W / 2, row1 + 20, 'cuatro negras', { color: 'dim', align: 'center', depth: 6 }));
  // Row 2: two eighths, a quarter rest, a quarter, two eighths.
  const row2 = 94;
  const eighths = (i: number) => {
    note(beat(i), row2, 'lime');
    note(beat(i) + 12, row2, 'lime');
    g.fillStyle(paletteInt('lime'), 1).fillRect(beat(i) + 4, row2 - 1, 13, 2);
  };
  eighths(0);
  bitmap(g, REST, beat(1) + 1, row2 + 1, 'amber');
  note(beat(2), row2, 'lime');
  eighths(3);
  texts.push(drawText(scene, ART_X + ART_W / 2, row2 + 20, 'corcheas y silencio', { color: 'dim', align: 'center', depth: 6 }));
  return [g, ...texts];
}

export function drawCardArt(scene: Phaser.Scene, art: CardArt, family: Family, strings: number): Destroyable[] {
  if (art === 'chordbox') return chordbox(scene, family);
  if (art === 'tab') return tab(scene, family, strings);
  return rhythm(scene);
}
