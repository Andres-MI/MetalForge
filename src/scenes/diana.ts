import Phaser from 'phaser';
import { drawText, placeText } from '../art/text';
import { addBackground, enterScene, H, W } from '../engine/kit';
import { hooks } from '../engine/hooks';
import { levelLabel, techniqueName } from '../exercises';
import { hearNote } from '../game/hearNote';
import { beginGame } from '../game/scene';
import { GAMES } from '../game/registry';
import { failureHint, goalLevels, goalsReached, goalTolerance, PitchCurve, plotRange } from '../game/techniques/curve';
import type { GameSceneData } from '../game/types';
import type { TechniqueKind } from '../model/exercise';
import { INSTRUMENTS, noteName, noteNameWithOctave } from '../model/instrument';
import { paletteInt, type PaletteKey } from '../ui/palette';
import { stringKey } from './stringsView';

/** The plot: where the pitch curve is drawn. */
const GX0 = 34;
const GX1 = W - 12;
const GY0 = 50;
const GY1 = 124;
/** Seconds of curve the plot shows before it starts to scroll. */
const WINDOW = 3.6;
const PPS = (GX1 - GX0 - 24) / WINDOW;
/** A gap in the readings longer than this breaks the line. */
const BREAK = 0.15;

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  color: PaletteKey;
}

/**
 * Diana: the sober LEARN game for techniques. The plot is your pitch: cents above the note you start on, in time. The
 * exercise draws the line to reach (a slide, the steps of a legato, a bend to +1 or +2 semitones, and back when it asks to
 * let go); play and your curve is drawn as it happens. No clock, no penalty: a wrong note or a missed landing shows what
 * you did and you try again. S skips a target, H plays the note you start from.
 */
export class DianaScene extends Phaser.Scene {
  constructor() {
    super('diana');
  }

  create(data: GameSceneData): void {
    enterScene(this, 'diana');
    addBackground(this);
    const { session, exercise } = data;
    const def = GAMES[data.params.gameId];
    const inst = INSTRUMENTS[exercise.instrument];
    const total = exercise.targets.length;
    const kindOf = (i: number): TechniqueKind => {
      const k = exercise.targets[Math.min(i, total - 1)].kind;
      if (k.type !== 'technique') throw new Error('Diana needs technique targets');
      return k;
    };

    let index = 0;
    let caught = 0;
    let skipped = 0;
    let over = false;
    let hint = '';
    let hintColor: PaletteKey = 'amber';
    let hintUntil = 0;
    let sub = '';
    let flashAt = -1e9;
    let pluckAt: number | null = null;
    let kind = kindOf(0);
    let levels = goalLevels(kind);
    let range = plotRange(levels);
    const curve = new PitchCurve(kind.path[0]);
    const sparks: Spark[] = [];
    let labels: Phaser.GameObjects.BitmapText[] = [];

    // ---- static layout ----
    drawText(this, 8, 8, 'DIANA', { scale: 2, color: def.accent, depth: 10 });
    drawText(this, W - 8, 8, `NIVEL ${data.level}`, { color: 'foam', align: 'right', depth: 10 });
    drawText(this, W - 8, 18, levelLabel('techniques', data.level, inst.id), { color: 'dim', align: 'right', depth: 10 });
    const progress = drawText(this, 8, 26, '', { color: 'dim', depth: 10 });
    const nameText = drawText(this, W / 2, 38, '', { color: 'foam', align: 'center', depth: 10 });
    const hintText = drawText(this, W / 2, 130, '', { scale: 2, color: 'amber', align: 'center', depth: 10 });
    const subText = drawText(this, W / 2, 150, '', { color: 'foam', align: 'center', depth: 10 });
    drawText(this, W / 2, H - 9, 'H oír la nota   S saltar   Esc salir', { color: 'dim', align: 'center', depth: 10 });
    const aim = this.add.sprite(GX1 - 4, GY0, 'target').setDepth(8);
    aim.play('target');
    const back = this.add.graphics().setDepth(3);
    const g = this.add.graphics().setDepth(7);
    const showProgress = () => placeText(progress, 8, 26, `${caught + skipped} / ${total}   en la diana ${caught}`, { color: 'dim' });
    showProgress();

    const yOf = (cents: number) => GY1 - ((cents - range.min) / (range.max - range.min)) * (GY1 - GY0);

    /** The labels of the semitone lines and the note the exercise starts on: rebuilt for every target. */
    const buildTarget = () => {
      kind = kindOf(index);
      levels = goalLevels(kind);
      range = plotRange(levels);
      curve.ref = kind.path[0];
      curve.clear();
      pluckAt = null;
      labels.forEach((l) => l.destroy());
      labels = [];
      for (let c = Math.ceil(range.min / 100) * 100; c <= range.max; c += 100) {
        const isGoal = levels.includes(c);
        const name = c === 0 ? noteNameWithOctave(kind.path[0]) : noteName(kind.path[0] + c / 100);
        labels.push(drawText(this, GX0 - 4, Math.round(yOf(c)) - 3, name, { color: c === 0 ? 'foam' : isGoal ? 'lime' : 'dim', align: 'right', depth: 10 }));
      }
      placeText(nameText, W / 2, 38, index < total ? techniqueName(kind) : '', { color: 'foam', align: 'center' });
      aim.setPosition(GX1 - 4, Math.round(yOf(levels[levels.length - 1]))).setVisible(true);
    };
    buildTarget();

    // ---- input ----
    const kb = this.input.keyboard;
    kb?.on('keydown-S', () => {
      if (!over && index < total) session.skipCurrent();
    });
    kb?.on('keydown-H', () => {
      if (over || index >= total) return;
      hearNote(kind.path[0], session.input.context);
      sub = kind.technique === 'bend' ? `Suena ${noteName(kind.path[0])}: sube ${kind.semitones === 2 ? 'un tono' : 'medio tono'}` : `Suena ${noteName(kind.path[0])} → ${noteName(kind.path[kind.path.length - 1])}`;
    });

    // ---- events ----
    session.on('heard', (e) => {
      if (e.type !== 'onset' || over) return;
      curve.clear();
      pluckAt = e.time;
      hint = '';
      sub = '';
    });
    session.on('track', (e) => {
      if (over || e.clarity < 0.6) return;
      if (pluckAt === null) pluckAt = e.time;
      curve.add(e.time, e.midi);
    });
    session.on('wrongAttempt', (r) => {
      const heard = r.heard?.[0];
      const why = failureHint(r.technique?.reason);
      hint = why || (heard !== undefined ? `Tocaste ${noteName(heard)}` : 'Otra vez');
      sub = r.technique?.reason === 'pitch' || r.technique?.reason === undefined ? `La nota de salida es ${noteName(kind.path[0])}` : r.technique.reason === 'target' && heard !== undefined ? `Llegaste a ${noteName(heard)}; la meta es ${noteName(kind.path[kind.path.length - 1])}` : '';
      hintColor = 'amber';
      hintUntil = this.time.now + 2400;
      curve.clear();
      pluckAt = null;
    });
    session.on('targetResolved', (r) => {
      const last = levels[levels.length - 1];
      if (r.judgement === 'hit') {
        caught++;
        const x = GX1 - 4;
        const y = yOf(last);
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          sparks.push({ x, y, vx: Math.cos(a) * (0.5 + (i % 3) * 0.35), vy: Math.sin(a) * (0.5 + (i % 3) * 0.35) - 0.2, born: this.time.now, color: i % 2 ? stringKey(kind.pos?.string ?? 0) : 'foam' });
        }
        hint = '¡EN LA DIANA!';
        hintColor = 'lime';
        const t = r.technique;
        sub = t?.picked ? 'Con púa vale; prueba a hacerlo sin púa' : t?.errorCents !== undefined ? `Afinación del bend: ${t.errorCents > 0 ? '+' : ''}${Math.round(t.errorCents)} cents` : '';
      } else {
        skipped++;
        hint = 'Siguiente';
        hintColor = 'dim';
        sub = '';
      }
      hintUntil = this.time.now + 1500;
      flashAt = this.time.now;
      index = r.index + 1;
      showProgress();
      if (index >= total) {
        over = true;
        labels.forEach((l) => l.destroy());
        labels = [];
        aim.setVisible(false);
        placeText(nameText, W / 2, 38, '', { color: 'foam', align: 'center' });
      } else buildTarget();
    });

    // ---- drawing ----
    const redraw = () => {
      const now = this.time.now;
      back.clear();
      g.clear();
      const live = index < total;
      back.fillStyle(paletteInt('abyss'), 0.55).fillRect(GX0, GY0, GX1 - GX0, GY1 - GY0);
      back.lineStyle(1, paletteInt('water'), 1).strokeRect(GX0 + 0.5, GY0 + 0.5, GX1 - GX0 - 1, GY1 - GY0 - 1);
      if (live) {
        const tol = goalTolerance(kind);
        const reached = goalsReached(curve, kind);
        // Semitone lines.
        for (let c = Math.ceil(range.min / 100) * 100; c <= range.max; c += 100) {
          back.lineStyle(1, paletteInt('water'), 0.7).lineBetween(GX0, Math.round(yOf(c)) + 0.5, GX1, Math.round(yOf(c)) + 0.5);
        }
        // Goal bands and lines: lime, cyan once the curve has been there.
        const done = Math.min(reached, levels.length);
        levels.forEach((c, i) => {
          const col: PaletteKey = i < done ? 'cyan' : 'lime';
          const y0 = yOf(c + tol);
          const y1 = yOf(c - tol);
          const pulse = 0.5 + 0.5 * Math.sin(now / 260);
          back.fillStyle(paletteInt(col), (i === done ? 0.16 + 0.1 * pulse : 0.12)).fillRect(GX0 + 1, y0, GX1 - GX0 - 2, y1 - y0);
          back.lineStyle(1, paletteInt(col), i === done ? 1 : 0.75).lineBetween(GX0 + 1, Math.round(yOf(c)) + 0.5, GX1 - 1, Math.round(yOf(c)) + 0.5);
        });
        // The curve: from the pluck, scrolling when it runs past the window.
        const head = curve.last;
        const col = stringKey(kind.pos?.string ?? 0);
        const t0 = pluckAt ?? (head ? head.time : 0);
        const scroll = head ? Math.max(0, (head.time - t0) * PPS - (GX1 - GX0 - 24)) : 0;
        const xOf = (time: number) => GX0 + 6 + (time - t0) * PPS - scroll;
        g.lineStyle(2, paletteInt(col), 1);
        let prev: { x: number; y: number; time: number } | null = null;
        for (const p of curve.points) {
          const x = xOf(p.time);
          const y = Math.max(GY0 + 1, Math.min(GY1 - 1, yOf(p.cents)));
          if (x >= GX0 && prev && p.time - prev.time <= BREAK) g.lineBetween(prev.x, prev.y, x, y);
          prev = { x, y, time: p.time };
        }
        if (head && now - flashAt > 300) {
          const hx = Math.min(GX1 - 2, xOf(head.time));
          const hy = Math.max(GY0 + 1, Math.min(GY1 - 1, yOf(head.cents)));
          g.fillStyle(paletteInt('foam'), 1).fillRect(Math.round(hx) - 1, Math.round(hy) - 1, 3, 3);
        }
        // Where the string starts: a small mark on the left of the 0 line until the player has plucked.
        if (!head) {
          const y0 = Math.round(yOf(0));
          g.fillStyle(paletteInt('foam'), 0.5 + 0.5 * Math.sin(now / 200)).fillRect(GX0 + 3, y0 - 1, 5, 3);
        }
      }

      const hintOn = now < hintUntil;
      placeText(hintText, W / 2, 130, hintOn ? hint : live && !curve.last ? `Toca ${noteNameWithOctave(kind.path[0])}` : '', { scale: 2, color: hintOn ? hintColor : 'foam', align: 'center' });
      placeText(subText, W / 2, 150, hintOn || sub.startsWith('Suena') ? sub : live && !curve.last ? 'y lleva tu tono hasta la línea verde' : '', { color: hintOn ? 'foam' : 'dim', align: 'center' });

      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        const age = (now - s.born) / 16;
        if (age > 40) {
          sparks.splice(i, 1);
          continue;
        }
        g.fillStyle(paletteInt(s.color), 1 - age / 40).fillRect(Math.round(s.x + s.vx * age), Math.round(s.y + s.vy * age + age * age * 0.004), 2, 2);
      }

      const head = curve.last;
      hooks.diana = {
        index,
        total,
        technique: live ? kind.technique : '',
        path: live ? [...kind.path] : [],
        goals: live ? [...levels] : [],
        cents: head && session.input.now() - head.time < 0.4 ? head.cents : null,
        reached: live ? goalsReached(curve, kind) : 0,
        hint: hintOn ? hint : '',
        caught,
        skipped,
        over,
      };
    };
    this.events.on(Phaser.Scenes.Events.UPDATE, redraw);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.events.off(Phaser.Scenes.Events.UPDATE, redraw);
      hooks.diana = null;
    });

    beginGame(this, data);
  }
}
