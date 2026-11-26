/** Drawing helpers shared by Eco and Contraseña: the small hint board (the region of the neck the phrases use). */
import type Phaser from 'phaser';
import { W } from '../engine/kit';
import type { FretPos, InstrumentId } from '../model/instrument';
import { paletteInt } from '../ui/palette';
import { stringKey } from './fretsDraw';

export { stringKey };

export interface HintBoard {
  /** Draws the notes of the zone (dim dots) and the first note of the phrase (bright, with its name). */
  show(zone: FretPos[], first: FretPos | null): void;
  destroy(): void;
}

const ROW = 6;
const PAD = 3;

/**
 * A compact fretboard strip: one line per string of the zone in its colour (the highest string on top), fret wires and the
 * numbers of the first and last fret. `geometry` is every position the level can ask for; `show` marks what the hint reveals.
 */
export function drawHintBoard(scene: Phaser.Scene, _instrument: InstrumentId, geometry: FretPos[], top: number): HintBoard {
  const strings = [...new Set(geometry.map((p) => p.string))].sort((a, b) => b - a);
  const maxFret = Math.max(...geometry.map((p) => p.fret));
  const slots = maxFret + 1;
  const step = Math.min(18, Math.floor(250 / slots));
  const left = Math.round((W - slots * step) / 2);
  const h = strings.length * ROW + PAD * 2;
  const rowY = (s: number) => top + PAD + strings.indexOf(s) * ROW + Math.floor(ROW / 2);
  const slotX = (f: number) => left + f * step + Math.floor(step / 2);

  const base = scene.add.graphics().setDepth(4);
  base.fillStyle(paletteInt('deep'), 0.9).fillRect(left - 2, top, slots * step + 4, h);
  base.lineStyle(1, paletteInt('water'), 1).strokeRect(left - 2 + 0.5, top + 0.5, slots * step + 3, h - 1);
  for (let f = 1; f <= slots; f++) base.fillStyle(paletteInt(f === 1 ? 'foam' : 'dim'), f === 1 ? 1 : 0.7).fillRect(left + f * step - (f === 1 ? 1 : 0), top + 1, f === 1 ? 2 : 1, h - 2);
  for (const s of strings) base.fillStyle(paletteInt(stringKey(s)), 0.75).fillRect(left, rowY(s), slots * step, 1);
  const marks = scene.add.graphics().setDepth(5);

  return {
    show(zone, first) {
      marks.clear();
      for (const p of zone) marks.fillStyle(paletteInt('foam'), 0.55).fillRect(slotX(p.fret) - 1, rowY(p.string) - 1, 3, 3);
      if (first) {
        const x = slotX(first.fret);
        const y = rowY(first.string);
        marks.fillStyle(paletteInt('lime'), 0.35).fillCircle(x, y, 5);
        marks.lineStyle(1, paletteInt('lime'), 1).strokeCircle(x + 0.5, y + 0.5, 4);
        marks.fillStyle(paletteInt('lime'), 1).fillRect(x - 1, y - 1, 3, 3);
      }
    },
    destroy() {
      base.destroy();
      marks.destroy();
    },
  };
}
