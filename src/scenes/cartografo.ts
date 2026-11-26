import Phaser from 'phaser';
import { drawText, placeText } from '../art/text';
import { addBackground, enterScene, H, W } from '../engine/kit';
import { hooks, type FretboardAskHook } from '../engine/hooks';
import { fretboardAsksString, fretboardZone, levelLabel, pcName } from '../exercises';
import { FretMap, cellKey, mapLayout } from '../game/cartografo/map';
import { answersOf, askView, heardMessage, heardName } from '../game/fretboard/ask';
import { rowY, slotX } from '../game/frets/board';
import { hearNote } from '../game/hearNote';
import { GAMES } from '../game/registry';
import { beginGame } from '../game/scene';
import type { GameSceneData } from '../game/types';
import { INSTRUMENTS, midiAt } from '../model/instrument';
import { JUDGEMENT_STYLE } from '../game/ui';
import { paletteInt, type PaletteKey } from '../ui/palette';
import { drawBoard, setTextColor, stringKey } from './fretsDraw';

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  color: PaletteKey;
}

/** Rows of the header: the question ("Toca" + string/octave), the big name with the feedback beside it, the beat bar. */
const TOCA_Y = 35;
const BIG_Y = 45;
const MSG_X = 112;
const BAR_Y = 64;

/**
 * Cartógrafo: the sober LEARN game for note names on the neck. It asks for a note (on a given string, or on any string
 * and in any octave); a right answer reveals its cell(s) on the map, which fills in like an exploration chart. A wrong
 * note only says which note you played: no clock, no penalty. From the level with a tempo the note is asked on the beat
 * (the judge then says early / late, nothing is lost). H plays the note, S skips it and shows where it was.
 */
export class CartografoScene extends Phaser.Scene {
  constructor() {
    super('cartografo');
  }

  create(data: GameSceneData): void {
    enterScene(this, 'cartografo');
    addBackground(this);
    const { session, exercise } = data;
    const def = GAMES[data.params.gameId];
    const inst = INSTRUMENTS[exercise.instrument];
    const level = data.level;
    const timed = exercise.timed;
    const total = exercise.targets.length;
    const zone = fretboardZone(inst.id, level);
    const { layout, cellH } = mapLayout(zone, W, 106);
    const art = drawBoard(this, layout, { pad: Math.floor(cellH / 2) + 2, openLabel: false });
    const map = new FretMap(inst.id, level);
    const names = new Map<string, string>();
    const asksString = fretboardAsksString(level);
    const viewOf = (i: number) => askView(inst.id, exercise.targets[Math.min(i, total - 1)]);

    let index = 0;
    let caught = 0;
    let skipped = 0;
    let over = false;
    let heard = '';
    let message = '';
    let messageColor: PaletteKey = 'dim';
    let messageUntil = 0;
    let countIn = 0;
    let flash: { cells: { string: number; fret: number }[]; at: number } | null = null;
    const sparks: Spark[] = [];

    // ---- static layout ----
    drawText(this, 8, 8, 'CARTÓGRAFO', { scale: 2, color: def.accent, depth: 10 });
    drawText(this, W - 8, 8, `NIVEL ${data.level}`, { color: 'foam', align: 'right', depth: 10 });
    drawText(this, 8, 25, levelLabel('fretboard', data.level, inst.id), { color: 'dim', depth: 10 });
    const progress = drawText(this, W - 60, 8, '', { color: 'dim', align: 'right', depth: 10 });
    drawText(this, 8, TOCA_Y, 'Toca', { color: 'dim', depth: 10 });
    const askText = drawText(this, 8, BIG_Y, '', { scale: 3, color: 'foam', depth: 10 });
    const detail = drawText(this, MSG_X, TOCA_Y, '', { color: 'foam', depth: 10 });
    const msg = drawText(this, MSG_X, BIG_Y + 2, '', { scale: 2, color: 'lime', depth: 10 });
    drawText(this, W / 2, H - 9, '0 = al aire   H oír la nota   S saltar   Esc salir', { color: 'dim', align: 'center', depth: 10 });
    const back = this.add.graphics().setDepth(3);
    const g = this.add.graphics().setDepth(7);
    const cellTexts = new Map<string, Phaser.GameObjects.BitmapText>();
    const showProgress = () => placeText(progress, W - 60, 8, `${caught + skipped}/${total}  mapa ${map.count}/${map.total}`, { color: 'dim', align: 'right' });
    showProgress();

    const say = (text: string, color: PaletteKey, ms = 2200) => {
      message = text;
      messageColor = color;
      messageUntil = this.time.now + ms;
    };

    // ---- input ----
    const kb = this.input.keyboard;
    kb?.on('keydown-S', () => {
      if (!over && !timed && index < total) session.skipCurrent();
    });
    kb?.on('keydown-H', () => {
      if (over || index >= total) return;
      const answers = answersOf(inst.id, exercise.targets[index], level);
      if (answers.length) hearNote(answers[0], session.input.context);
    });

    // ---- events ----
    session.on('countIn', (n) => (countIn = n));
    session.on('go', () => (countIn = 0));
    session.on('wrongAttempt', (r) => {
      const midi = r.heard?.[0];
      if (midi === undefined) return;
      heard = heardName(midi, viewOf(r.index).flat);
      say(heardMessage(viewOf(r.index), midi), 'violet', 2600);
    });
    session.on('targetResolved', (r) => {
      const target = exercise.targets[r.index];
      const v = viewOf(r.index);
      const right = r.judgement === 'hit' || r.judgement === 'early' || r.judgement === 'late';
      if (right) {
        caught++;
        const fresh = map.reveal(target);
        const t = this.time.now;
        for (const p of map.cellsOf(target)) {
          const key = cellKey(p);
          if (!names.has(key)) names.set(key, pcName(midiAt(inst, p), v.flat ? 'flat' : 'sharp'));
        }
        for (const p of fresh) {
          const x = slotX(layout, p.fret);
          const y = rowY(layout, p.string);
          for (let i = 0; i < 10; i++) {
            const a = (i / 10) * Math.PI * 2;
            sparks.push({ x, y, vx: Math.cos(a) * (0.4 + (i % 3) * 0.3), vy: Math.sin(a) * (0.4 + (i % 3) * 0.3) - 0.15, born: t, color: i % 2 ? stringKey(p.string) : 'foam' });
          }
        }
        if (timed && r.judgement !== 'hit') say(`${JUDGEMENT_STYLE[r.judgement].label}: ${v.name}`, JUDGEMENT_STYLE[r.judgement].color, 1400);
        else say(fresh.length ? `¡${v.name}! Mapa +${fresh.length}` : `¡${v.name}!`, 'lime', 1400);
      } else if (r.judgement === 'miss' && !timed) {
        skipped++;
        flash = { cells: map.cellsOf(target), at: this.time.now };
        say(`Era ${v.name}: mira dónde`, 'amber', 1800);
      } else {
        skipped++;
        heard = r.heard?.[0] !== undefined ? heardName(r.heard[0], v.flat) : '';
        flash = { cells: map.cellsOf(target), at: this.time.now };
        say(heard ? `Tocaste ${heard}, era ${v.name}` : `Era ${v.name}`, 'amber', 2200);
      }
      index = r.index + 1;
      if (right) heard = '';
      showProgress();
      if (index >= total) over = true;
    });

    // ---- drawing ----
    const redraw = () => {
      const now = this.time.now;
      g.clear();
      back.clear();
      art.nums.forEach((t) => setTextColor(t, 'foam'));
      const live = !over && index < total;
      const v = live ? viewOf(index) : null;
      const target = live ? exercise.targets[index] : null;

      // The map: faint fog on the cells still to discover, colour and name on the discovered ones.
      for (const p of zone) {
        const key = cellKey(p);
        const x = layout.left + p.fret * layout.step;
        const y = rowY(layout, p.string);
        if (map.has(p)) {
          back.fillStyle(paletteInt('abyss'), 0.8).fillRect(x + 1, y - Math.floor(cellH / 2), layout.step - 1, cellH);
          back.fillStyle(paletteInt(stringKey(p.string)), 0.22).fillRect(x + 1, y - Math.floor(cellH / 2), layout.step - 1, cellH);
          back.fillStyle(paletteInt(stringKey(p.string)), 0.9).fillRect(x + 1, y - Math.floor(cellH / 2), layout.step - 1, 1);
          let t = cellTexts.get(key);
          if (!t) {
            t = drawText(this, slotX(layout, p.fret), y - 3, names.get(key) ?? '', { color: 'foam', align: 'center', depth: 6 });
            cellTexts.set(key, t);
          }
        } else if (fogged(level, midiAt(inst, p))) {
          g.fillStyle(paletteInt('dim'), 0.35).fillRect(slotX(layout, p.fret), y, 1, 1);
        }
      }

      if (v && target) {
        // The asked string glows (levels that ask for it); the question in big letters.
        if (v.string !== null && asksString) {
          const y = rowY(layout, v.string);
          const pulse = 0.5 + 0.5 * Math.sin(now / 260);
          back.fillStyle(paletteInt(stringKey(v.string)), 0.1 + 0.1 * pulse).fillRect(layout.left, y - Math.floor(cellH / 2), layout.slots * layout.step, cellH);
        }
        placeText(askText, 8, BIG_Y, v.big, { scale: 3, color: v.string !== null ? stringKey(v.string) : 'foam' });
        placeText(detail, MSG_X, TOCA_Y, v.detail, { color: v.string !== null ? stringKey(v.string) : 'foam' });
        if (timed && countIn === 0) {
          const beat = session.beat();
          const left = (target.beat ?? 0) - beat;
          const frac = Math.max(0, Math.min(1, 1 - left / 4));
          g.fillStyle(paletteInt('dim'), 0.6).fillRect(MSG_X, BAR_Y, W - 8 - MSG_X, 3);
          g.fillStyle(paletteInt(left < 0.3 ? 'lime' : 'cyan'), 1).fillRect(MSG_X, BAR_Y, Math.round((W - 8 - MSG_X) * frac), 3);
        }
      } else {
        placeText(askText, 8, BIG_Y, 'FIN', { scale: 3, color: 'cyan' });
        placeText(detail, MSG_X, TOCA_Y, '', {});
      }

      if (flash) {
        const age = now - flash.at;
        if (age < 1600) {
          for (const p of flash.cells) {
            const x = layout.left + p.fret * layout.step;
            const y = rowY(layout, p.string);
            g.lineStyle(1, paletteInt('amber'), 0.9 * (1 - age / 1600) + 0.1).strokeRect(x + 1.5, y - Math.floor(cellH / 2) + 0.5, layout.step - 2, cellH - 1);
          }
        } else flash = null;
      }

      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        const age = (now - s.born) / 16;
        if (age > 40) {
          sparks.splice(i, 1);
          continue;
        }
        g.fillStyle(paletteInt(s.color), 1 - age / 40).fillRect(Math.round(s.x + s.vx * age), Math.round(s.y + s.vy * age + age * age * 0.004), 2, 2);
      }

      const on = now < messageUntil;
      const shown = on ? message : timed && countIn > 0 && live ? `Cuenta: ${countIn}` : '';
      placeText(msg, MSG_X, BIG_Y + 2, shown, { scale: shown.length <= 16 ? 2 : 1, color: on ? messageColor : 'cyan' });

      const ask: FretboardAskHook | null =
        v && target ? { name: v.big, detail: v.detail, string: v.string, pc: v.pc, octave: v.octave, answers: answersOf(inst.id, target, level) } : null;
      hooks.cartografo = { index, total, timed, ask, cells: zone.filter((p) => map.has(p)).map(cellKey), mapTotal: map.total, caught, skipped, heard, msg: on ? message : '', over };
    };
    this.events.on(Phaser.Scenes.Events.UPDATE, redraw);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.events.off(Phaser.Scenes.Events.UPDATE, redraw);
      hooks.cartografo = null;
    });

    beginGame(this, data);
  }
}

/** Cells that can still be discovered at a level (white keys until level 7). */
function fogged(level: number, midi: number): boolean {
  return level >= 7 || [0, 2, 4, 5, 7, 9, 11].includes(midi % 12);
}
