/**
 * Drawing shared by Compás and Concierto: the stroke lane (the pattern over the beat), the guide arrows and a small bass tab.
 * Data and rules: src/game/strumming/pattern.ts. The arrows only show which way the hand goes: audio cannot tell down from up,
 * so only the MOMENT of each stroke is judged (and the chord on the first stroke of each chord).
 */
import type Phaser from 'phaser';
import { drawText, placeText } from '../art/text';
import { barsOf, kickBeats, segmentsOf, strokesOf, type Segment, type Stroke } from '../game/strumming/pattern';
import { panel } from '../game/ui';
import type { Exercise, Judgement } from '../model/exercise';
import { INSTRUMENTS, type InstrumentId } from '../model/instrument';
import { paletteInt, type PaletteKey } from '../ui/palette';
import { stringKey } from './fretsDraw';

export type StrokeResult = 'pending' | Judgement;

const RESULT_COLOR: Record<Judgement, PaletteKey> = { hit: 'lime', early: 'amber', late: 'amber', wrong: 'magenta', miss: 'dim' };

/** A guide arrow centred at (cx, cy): `big` for the first stroke of a chord. */
export function drawArrow(g: Phaser.GameObjects.Graphics, cx: number, cy: number, dir: 'down' | 'up', color: PaletteKey, alpha: number, big: boolean): void {
  const shaftW = big ? 3 : 2;
  const shaftH = big ? 8 : 6;
  const headW = big ? 11 : 7;
  const headH = big ? 6 : 4;
  const total = shaftH + headH;
  const top = Math.round(cy - total / 2);
  g.fillStyle(paletteInt(color), alpha);
  const sx = Math.round(cx - shaftW / 2);
  if (dir === 'down') {
    g.fillRect(sx, top, shaftW, shaftH);
    g.fillTriangle(Math.round(cx - headW / 2), top + shaftH, Math.round(cx + headW / 2), top + shaftH, Math.round(cx), top + total);
  } else {
    g.fillRect(sx, top + headH, shaftW, shaftH);
    g.fillTriangle(Math.round(cx - headW / 2), top + headH, Math.round(cx + headW / 2), top + headH, Math.round(cx), top);
  }
}

export interface LaneOptions {
  /** Top of the lane panel, height, and x of the hit line. */
  y: number;
  h?: number;
  hitX: number;
  /** Pixels per beat. */
  pxBeat: number;
  depth?: number;
  /** Draw the kick drum row (bass). */
  kick?: boolean;
  /** Left edge of the visible lane (strokes are clipped there). */
  left?: number;
}

/** The pattern of an exercise as a lane of guide arrows moving to a hit line, with chord names, rests and the kick row. */
export class StrokeLane {
  readonly strokes: Stroke[];
  readonly segments: Segment[];
  readonly results: StrokeResult[];
  /** Time (scene ms) each stroke was judged, for the flash. */
  private readonly judgedAt: number[];
  private readonly g: Phaser.GameObjects.Graphics;
  private readonly names: Phaser.GameObjects.BitmapText[] = [];
  private readonly nums: Phaser.GameObjects.BitmapText[] = [];
  private readonly h: number;
  private readonly left: number;
  private readonly bars: number;
  private readonly kicks: number[];

  constructor(
    scene: Phaser.Scene,
    ex: Exercise,
    private readonly o: LaneOptions,
  ) {
    this.strokes = strokesOf(ex);
    this.segments = segmentsOf(ex);
    this.results = ex.targets.map(() => 'pending' as StrokeResult);
    this.judgedAt = ex.targets.map(() => -1e9);
    this.h = o.h ?? 54;
    this.left = o.left ?? 8;
    this.bars = barsOf(ex);
    this.kicks = o.kick ? kickBeats(ex) : [];
    const depth = o.depth ?? 5;
    panel(scene.add.graphics().setDepth(depth - 1), 4, o.y, 312, this.h, 'dim', 'abyss', 0.86);
    this.g = scene.add.graphics().setDepth(depth);
    for (let i = 0; i < 7; i++) this.names.push(drawText(scene, 0, 0, '', { color: 'amber', depth: depth + 1 }));
    for (let i = 0; i < 11; i++) this.nums.push(drawText(scene, 0, 0, '', { color: 'dim', depth: depth + 1 }));
  }

  setResult(index: number, judgement: Judgement, nowMs: number): void {
    this.results[index] = judgement;
    this.judgedAt[index] = nowMs;
  }

  private x(beat: number, now: number): number {
    return Math.round(this.o.hitX + (beat - now) * this.o.pxBeat);
  }

  /** Index (in `segments`) of the chord segment at a beat. */
  segmentAt(beat: number): number {
    let s = 0;
    this.segments.forEach((seg, i) => {
      if (seg.beat <= beat + 1e-6) s = i;
    });
    return s;
  }

  draw(beat: number, nowMs: number): void {
    const { y, hitX } = this.o;
    const g = this.g;
    g.clear();
    const lo = this.left;
    const hi = 313;
    const rowArrow = y + 22;
    const rowKick = y + 38;
    const inView = (x: number) => x >= lo && x <= hi;
    const curSeg = this.segmentAt(beat + 0.25);

    // Grid: eighth-note slots as dim dots (an empty slot is a rest), beat ticks and bar lines.
    const first = Math.floor(beat - 2);
    const last = Math.ceil(beat + (hi - hitX) / this.o.pxBeat + 1);
    let n = 0;
    for (let b = Math.max(0, first); b <= Math.min(this.bars * 4, last); b++) {
      const x = this.x(b, beat);
      const bar = b % 4 === 0;
      if (inView(x) && b < this.bars * 4) {
        g.fillStyle(paletteInt(bar ? 'dim' : 'water'), bar ? 0.9 : 0.8).fillRect(x, y + 14, 1, bar ? 36 : 30);
        g.fillStyle(paletteInt('dim'), 0.55).fillRect(x, rowArrow + 12, 1, 1);
        const xe = this.x(b + 0.5, beat);
        if (inView(xe)) g.fillStyle(paletteInt('water'), 1).fillRect(xe, rowArrow, 1, 1);
        if (n < this.nums.length) {
          placeText(this.nums[n], x + 2, y + this.h - 9, String((b % 4) + 1), { color: Math.abs(b - beat) < 0.5 ? 'foam' : 'dim' });
          n++;
        }
      }
    }
    for (; n < this.nums.length; n++) placeText(this.nums[n], 0, -20, '', {});

    // Kick drum row (bass).
    for (const kb of this.kicks) {
      const x = this.x(kb, beat);
      if (!inView(x) || x > hi - 4) continue;
      const near = Math.abs(kb - beat) < 0.12;
      g.fillStyle(paletteInt('magenta'), near ? 1 : 0.55).fillCircle(x, rowKick, near ? 5 : 4);
      g.lineStyle(1, paletteInt('abyss'), 1).strokeCircle(x, rowKick, near ? 5 : 4);
    }

    // Strokes.
    this.strokes.forEach((s) => {
      const x = this.x(s.beat, beat);
      if (!inView(x) || x > hi - 4) return;
      const res = this.results[s.index];
      const age = nowMs - this.judgedAt[s.index];
      if (res === 'pending') {
        const colour: PaletteKey = s.dir === 'down' ? 'cyan' : 'violet';
        const upcoming = s.beat - beat < 1.2 && s.beat >= beat - 0.3;
        if (s.first) {
          g.lineStyle(1, paletteInt('amber'), 1).strokeRect(x - 8.5, rowArrow - 10.5, 17, 21);
          drawArrow(g, x, rowArrow, s.dir, colour, 1, true);
        } else drawArrow(g, x, rowArrow, s.dir, colour, upcoming ? 1 : 0.8, false);
      } else {
        const c = RESULT_COLOR[res];
        if (res === 'miss') {
          g.lineStyle(1, paletteInt('magenta'), 0.7);
          g.lineBetween(x - 3, rowArrow - 3, x + 3, rowArrow + 3).lineBetween(x - 3, rowArrow + 3, x + 3, rowArrow - 3);
        } else {
          drawArrow(g, x, rowArrow, s.dir, c, age < 300 ? 1 : 0.55, s.first);
          if (age < 260) g.lineStyle(1, paletteInt(c), 1 - age / 260).strokeCircle(x, rowArrow, 6 + age / 22);
        }
      }
    });

    // Chord names above the first stroke of each segment (the current one in foam).
    let k = 0;
    this.segments.forEach((seg, i) => {
      const x = this.x(seg.beat, beat);
      if (!inView(x) || x > hi - 14 || k >= this.names.length) return;
      placeText(this.names[k], x - 2, y + 2, seg.name, { color: i === curSeg ? 'foam' : 'amber' });
      k++;
    });
    for (; k < this.names.length; k++) placeText(this.names[k], 0, -20, '', {});

    // Hit line.
    g.fillStyle(paletteInt('foam'), 0.9).fillRect(hitX, y + 2, 1, this.h - 4);
    g.fillStyle(paletteInt('cyan'), 0.18).fillRect(hitX - 5, y + 2, 11, this.h - 4);
  }

  destroy(): void {
    this.g.destroy();
    this.names.forEach((t) => t.destroy());
    this.nums.forEach((t) => t.destroy());
  }
}

/** A small bass tab: one line per string in its colour and a dot with the fret number where the next note goes. */
export function drawBassTab(g: Phaser.GameObjects.Graphics, instrument: InstrumentId, x: number, y: number, pos: { string: number; fret: number } | null, color: PaletteKey): void {
  const strings = INSTRUMENTS[instrument].openStrings.length;
  const w = 66;
  for (let s = 0; s < strings; s++) {
    // The highest string on top, as a tab is read.
    const row = strings - 1 - s;
    g.fillStyle(paletteInt(stringKey(s)), s === pos?.string ? 1 : 0.6).fillRect(x, y + row * 7, w, 1);
  }
  if (!pos) return;
  const px = x + 4 + Math.round(((w - 8) * Math.min(12, pos.fret)) / 12);
  const py = y + (strings - 1 - pos.string) * 7;
  g.fillStyle(paletteInt('abyss'), 1).fillCircle(px, py, 4);
  g.fillStyle(paletteInt(color), 1).fillCircle(px, py, 3);
}
