import Phaser from 'phaser';
import { drawText, placeText } from '../art/text';
import { measureText } from '../art/font';
import { addBackground, enterScene, profileStore, W } from '../engine/kit';
import { hooks } from '../engine/hooks';
import { generate, levelLabel, techniqueName } from '../exercises';
import { MAX_HEARTS, CoheteRun, WAVES } from '../game/cohete/state';
import { makeFakeControl } from '../game/fakePlayer';
import { FakeInput } from '../game/input';
import { saveArcadeBest } from '../game/progressBlob';
import { GAMES } from '../game/registry';
import { beginGame, showResults, trackEnergy } from '../game/scene';
import type { GameSession } from '../game/session';
import { failureHint, goalLevels, goalsReached, goalTolerance, PitchCurve, plotRange } from '../game/techniques/curve';
import type { GameSceneData } from '../game/types';
import type { Exercise, TechniqueKind } from '../model/exercise';
import { INSTRUMENTS, noteName } from '../model/instrument';
import { summarize } from '../scoring/summary';
import type { ScoredTarget } from '../scoring/types';
import { paletteInt, type PaletteKey } from '../ui/palette';
import { stringKey } from './stringsView';

const SEED_STEP = 7919;
const START_DELAY = 1.6;
const NEXT_DELAY = 0.45;
/** The cave: walls above and below, the flight corridor between. */
const CAVE_TOP = 46;
const CAVE_BOTTOM = 134;
const FLY_TOP = 55;
const FLY_BOTTOM = 125;
const SHIP_X = 54;
/** Where a gate starts (right edge) and how far its gaps are from each other. */
const GATE_START = W - 24;
const GATE_END = SHIP_X + 30;
const GAP_DX = 15;
const GAP_H = 22;
/** Timed level: pixels per beat. */
const PX_PER_BEAT = 36;
const SCROLL = 34;
const MSG_Y = 138;
const SUB_Y = 156;

interface Pop {
  text: string;
  x: number;
  y: number;
  color: PaletteKey;
  born: number;
}

/**
 * Cohete: the ARCADE practice game for techniques. The rocket flies through a cave and its height is the pitch you play
 * (cents above the note of the gate). A gate with gaps comes at you: each gap is a place the pitch has to go (the note you
 * start on, the fret a slide lands on, the steps of a legato, the top of a bend and the way back). Play the technique before the
 * gate reaches the rocket. Rules: src/game/cohete/state.ts. Level 10 is on the beat: the gates arrive in time.
 */
export class CoheteScene extends Phaser.Scene {
  constructor() {
    super('cohete');
  }

  create(data: GameSceneData): void {
    enterScene(this, 'cohete');
    addBackground(this);
    const store = profileStore(this);
    const def = GAMES[data.params.gameId];
    const baseSeed = data.params.seed ?? 1;
    const inst = INSTRUMENTS[data.exercise.instrument];
    const timed = data.exercise.timed;
    const run = new CoheteRun(data.level, inst.id);

    let session: GameSession = data.session;
    let exercise: Exercise = data.exercise;
    let offs: (() => void)[] = [];
    let pending: 'next' | 'fail' | null = null;
    let gateIdx = 0;
    let skipping = 0;
    let ended = false;
    let banner = '';
    let bannerSub = '';
    let bannerColor: PaletteKey = 'amber';
    let bannerUntil = 0;
    let hint = '';
    let hintUntil = 0;
    let pop: Pop | null = null;
    let hurtAt = -1e9;
    let passAt = -1e9;
    let passColor: PaletteKey = 'lime';
    let shipY = (FLY_TOP + FLY_BOTTOM) / 2;
    const curve = new PitchCurve(60);
    /** Final results of completed stretches; if none was completed the results use every attempt instead. */
    const completed: ScoredTarget[] = [];
    const attempted: ScoredTarget[] = [];

    const seedOf = (wave: number) => baseSeed + (wave - 1) * SEED_STEP;
    const exerciseOf = (wave: number) => (wave === 1 ? data.exercise : generate(data.skill, { instrument: inst.id, level: data.level, seed: seedOf(wave), length: def.length }));
    const now = () => session.input.now();
    const kindOf = (i: number): TechniqueKind => {
      const k = exercise.targets[Math.min(i, exercise.targets.length - 1)].kind;
      if (k.type !== 'technique') throw new Error('Cohete needs technique targets');
      return k;
    };

    // ---- static layout ----
    drawText(this, 8, 8, 'COHETE', { scale: 2, color: def.accent, depth: 10 });
    const scoreText = drawText(this, W / 2 + 14, 8, '0', { scale: 2, color: 'foam', align: 'center', depth: 10 });
    const comboText = drawText(this, W / 2 + 14, 26, '', { color: 'dim', align: 'center', depth: 10 });
    drawText(this, W - 8, 8, `NIVEL ${data.level}`, { color: 'foam', align: 'right', depth: 10 });
    const waveText = drawText(this, W - 8, 18, '', { color: 'dim', align: 'right', depth: 10 });
    const limitText = drawText(this, W - 8, 28, '', { color: 'dim', align: 'right', depth: 10 });
    drawText(this, W / 2, 171, levelLabel('techniques', data.level, inst.id), { color: 'dim', align: 'center', depth: 10 });
    const hearts = Array.from({ length: MAX_HEARTS }, (_, i) => this.add.image(8 + i * 10, 24, 'heart').setOrigin(0, 0).setDepth(10));
    const msg = drawText(this, W / 2, MSG_Y, '', { scale: 2, color: 'amber', align: 'center', depth: 10 });
    const sub = drawText(this, W / 2, SUB_Y, '', { color: 'foam', align: 'center', depth: 10 });
    const popText = drawText(this, 0, 0, '', { color: 'lime', align: 'center', depth: 12 });
    // The cave walls scroll: a strip of rock above and below the flight corridor.
    const roofRock = this.add.tileSprite(0, CAVE_TOP - 5, W, 10, 'cave-rock').setOrigin(0, 0.5).setDepth(2);
    const floorRock = this.add.tileSprite(0, CAVE_BOTTOM + 5, W, 10, 'cave-rock').setOrigin(0, 0.5).setDepth(2);
    const back = this.add.graphics().setDepth(3);
    const g = this.add.graphics().setDepth(7);
    const ship = this.add.sprite(SHIP_X, shipY, 'rocket').setDepth(8);
    ship.play('rocket');

    const showHud = () => {
      placeText(scoreText, W / 2 + 14, 8, String(run.score), { scale: 2, color: 'foam', align: 'center' });
      const m = run.multiplier;
      placeText(comboText, W / 2 + 14, 26, `RACHA ${run.combo}  ·  x${m}`, { color: m >= 4 ? 'lime' : m >= 2 ? 'cyan' : 'foam', align: 'center' });
      placeText(waveText, W - 8, 18, `TRAMO ${run.wave}/${WAVES}`, { color: 'dim', align: 'right' });
      placeText(limitText, W - 8, 28, timed ? 'A TEMPO' : `TIEMPO ${run.limit.toFixed(1)} S`, { color: 'dim', align: 'right' });
      hearts.forEach((h, i) => h.setTexture(i < run.hearts ? 'heart' : 'heart-empty'));
    };
    const popAt = (x: number, y: number, text: string, color: PaletteKey) => {
      pop = { text, x, y, color, born: this.time.now };
    };
    const yOfLevel = (levels: number[]) => {
      const r = plotRange(levels);
      return (cents: number) => FLY_BOTTOM - ((cents - r.min) / (r.max - r.min)) * (FLY_BOTTOM - FLY_TOP);
    };

    // ---- gates ----
    /** The gate the rocket is facing: the one the arcade spawned (untimed) or the first unresolved target (timed). */
    const spawnGate = (delay: number) => {
      if (timed) return;
      run.spawn(gateIdx, now(), delay);
      curve.ref = kindOf(gateIdx).path[0];
      curve.clear();
    };
    const liveIndex = (): number | null => (ended ? null : timed ? (session.currentIndex >= 0 && session.currentIndex < exercise.targets.length ? session.currentIndex : null) : run.live ? run.live.index : null);

    const wire = (s: GameSession) => {
      offs.forEach((f) => f());
      offs = [
        s.on('wrongAttempt', (r) => onWrong(s, r)),
        s.on('targetResolved', (r) => onResolved(s, r)),
        s.on('finished', (_summary, results) => onFinished(s, results)),
        s.on('heard', (e) => {
          if (s !== session || e.type !== 'onset') return;
          curve.clear();
          const i = liveIndex();
          if (i !== null) curve.ref = kindOf(i).path[0];
        }),
        s.on('track', (e) => {
          if (s !== session || e.clarity < 0.6) return;
          const i = liveIndex();
          if (i !== null) curve.ref = kindOf(i).path[0];
          curve.add(e.time, e.midi);
        }),
        trackEnergy(this, s),
      ];
      hooks.fake = s.input instanceof FakeInput ? makeFakeControl(s, s.input) : null;
    };

    const startWave = (wave: number) => {
      exercise = wave === 1 ? data.exercise : exerciseOf(wave);
      gateIdx = 0;
      skipping = 0;
      hint = '';
      curve.clear();
    };

    const onWrong = (s: GameSession, r: ScoredTarget) => {
      if (s !== session || ended || pending) return;
      if (!timed && (!run.live || !run.wrong(now()))) return;
      const heard = r.heard?.[0];
      const why = failureHint(r.technique?.reason);
      hint = why || (heard !== undefined ? `Tocaste ${noteName(heard)}` : 'Otra vez');
      hintUntil = this.time.now + 1800;
      curve.clear();
      showHud();
    };

    const onResolved = (s: GameSession, r: ScoredTarget) => {
      if (s !== session || ended) return;
      attempted.push(r);
      hooks.judged.push({ index: r.index, judgement: r.judgement, deltaMs: Math.round(r.delta * 1000) });
      if (skipping > 0) {
        skipping--;
        return;
      }
      if (pending) return;
      const good = r.judgement === 'hit' || r.judgement === 'early' || r.judgement === 'late';
      if (timed) {
        // On the beat: a gate that was not passed when it arrived is a crash.
        run.spawn(r.index, now(), 0);
        if (good) passed(run.pass(now(), r.wrongAttempts === 0 && r.judgement !== 'early' && r.judgement !== 'late', run.limit / 2));
        else if (run.crash()) {
          crashed();
          pending = 'fail';
        } else crashed();
        showHud();
        return;
      }
      if (!good) return;
      passed(run.pass(now(), r.wrongAttempts === 0));
      gateIdx++;
      if (gateIdx < exercise.targets.length) spawnGate(NEXT_DELAY);
      showHud();
    };

    const passed = (res: ReturnType<CoheteRun['pass']>) => {
      if (!res) return;
      passAt = this.time.now;
      passColor = res.clean ? 'lime' : 'amber';
      popAt(SHIP_X + 40, shipY - 18, `+${res.points}`, passColor);
      hint = res.clean ? '' : 'Vale, pero no limpio';
      hintUntil = this.time.now + 1400;
    };

    const crashed = () => {
      hurtAt = this.time.now;
      this.cameras.main.flash(120, 255, 63, 180, false);
      this.cameras.main.shake(140, 0.006);
      popAt(SHIP_X + 40, shipY - 18, 'CHOCASTE', 'magenta');
    };

    const onFinished = (s: GameSession, results: ScoredTarget[]) => {
      if (s !== session || ended || pending) return;
      completed.push(...results);
      const end = run.completeWave();
      showHud();
      if (end.over) finishRun();
      else pending = 'next';
    };

    const timeoutNow = () => {
      const i = run.live!.index;
      const failed = run.crash();
      crashed();
      showHud();
      if (failed) {
        pending = 'fail';
        return;
      }
      gateIdx = i + 1;
      skipping = 1;
      session.skipCurrent();
      if (gateIdx < exercise.targets.length) spawnGate(NEXT_DELAY);
    };

    const finishRun = () => {
      if (ended) return;
      ended = true;
      banner = '';
      placeText(msg, W / 2, MSG_Y, 'FIN', { scale: 2, color: 'cyan', align: 'center' });
      const pool = completed.length ? completed : attempted;
      const summary = summarize(pool, Math.max(1, pool.length), timed, 0);
      const open = (previousBest: number, newBest: boolean) => {
        if (!this.scene.isActive()) return;
        showResults(this, { params: data.params, mode: data.mode, level: data.level, skill: data.skill, summary, arcade: { score: run.score, bestCombo: run.bestCombo, previousBest, newBest } });
      };
      saveArcadeBest(store, inst.id, def.id, data.level, { score: run.score, bestCombo: run.bestCombo }).then(
        (b) => open(b.previousBest, b.newBest),
        () => open(0, false),
      );
    };

    const switchWave = () => {
      session.release();
      if (session.input instanceof FakeInput) session.input.clearPending();
      pop = null;
      startWave(run.wave);
      session = session.spawn(exercise);
      wire(session);
      session.start();
      spawnGate(START_DELAY);
      bannerUntil = this.time.now + 2400;
    };

    const step = () => {
      if (ended || !pending) return;
      const what = pending;
      pending = null;
      if (what === 'fail') {
        const f = run.failWave();
        if (f.over) {
          session.release();
          showHud();
          finishRun();
          return;
        }
        banner = 'Otra vez, más despacio';
        bannerSub = timed ? 'MISMO TRAMO, CON LOS CORAZONES LLENOS' : `MÁS TIEMPO: ${f.limit.toFixed(1)} S POR PUERTA`;
        bannerColor = 'amber';
      } else {
        banner = `TRAMO ${run.wave}`;
        bannerSub = timed ? 'LAS PUERTAS LLEGAN A TEMPO' : `TIEMPO ${run.limit.toFixed(1)} S POR PUERTA`;
        bannerColor = 'cyan';
      }
      switchWave();
      showHud();
    };

    // ---- drawing ----
    let lastFrame = this.time.now;
    const redraw = () => {
      step();
      const t = this.time.now;
      const dt = Math.min(0.1, (t - lastFrame) / 1000);
      lastFrame = t;
      const tNow = now();
      if (!timed && !ended && !pending && run.live && run.expired(tNow)) timeoutNow();
      if (!ended) {
        roofRock.tilePositionX += SCROLL * dt;
        floorRock.tilePositionX += SCROLL * dt;
      }

      back.clear();
      g.clear();
      const li = liveIndex();
      const kind = li !== null ? kindOf(li) : null;
      const levels = kind ? goalLevels(kind) : [0];
      const yOf = yOfLevel(levels);
      const col = kind ? stringKey(kind.pos?.string ?? 0) : 'cyan';

      // Corridor floor lines (very dim) so the height reads.
      back.lineStyle(1, paletteInt('water'), 0.5);
      for (let c = Math.ceil(plotRange(levels).min / 100) * 100; c <= plotRange(levels).max; c += 100) back.lineBetween(0, Math.round(yOf(c)) + 0.5, W, Math.round(yOf(c)) + 0.5);

      // The gate: one wall per goal level with a gap at its height; the countdown is the distance to the rocket.
      let frac = 0;
      let gateX = GATE_START;
      if (kind && li !== null) {
        if (timed) {
          const beat = session.beat();
          gateX = GATE_END + ((exercise.targets[li].beat ?? 0) - beat) * PX_PER_BEAT;
          frac = Math.max(0, Math.min(1, (gateX - GATE_END) / (GATE_START - GATE_END)));
        } else {
          frac = Math.max(0, Math.min(1, (run.remaining(tNow) ?? 0) / (run.live?.limit ?? 1)));
          gateX = GATE_END + (GATE_START - GATE_END) * frac;
        }
        const urgent: PaletteKey = frac > 0.5 ? col : frac > 0.25 ? 'amber' : 'magenta';
        const reached = goalsReached(curve, kind);
        const tol = goalTolerance(kind);
        levels.forEach((c, i) => {
          const x = Math.round(gateX + i * GAP_DX);
          if (x > W) return;
          const gy = yOf(c);
          const open = i < reached;
          const wall: PaletteKey = open ? 'cyan' : urgent;
          const top = gy - GAP_H / 2;
          const bot = gy + GAP_H / 2;
          back.fillStyle(paletteInt(wall), 0.5).fillRect(x - 2, CAVE_TOP, 5, Math.max(0, top - CAVE_TOP));
          back.fillStyle(paletteInt(wall), 0.5).fillRect(x - 2, bot, 5, Math.max(0, CAVE_BOTTOM - bot));
          back.fillStyle(paletteInt(wall), 0.95).fillRect(x - 2, top - 1, 5, 2).fillRect(x - 2, bot - 1, 5, 2);
          // The gap itself shows the tolerance of the landing.
          const th = Math.max(2, (yOf(c - tol) - yOf(c + tol)) / 2);
          g.fillStyle(paletteInt(open ? 'cyan' : 'lime'), 0.2).fillRect(x - 6, gy - th, 13, th * 2);
          if (i === levels.length - 1 && !open) {
            g.lineStyle(1, paletteInt('lime'), 0.9).strokeCircle(x + 1, gy, 4);
          }
        });
      }

      // The rocket: its height is the pitch; it settles back to the first note when nothing rings.
      const head = curve.last;
      const live = !!head && tNow - head.time < 0.45;
      const target = live ? Math.max(FLY_TOP, Math.min(FLY_BOTTOM, yOf(head!.cents))) : yOf(0);
      shipY += (target - shipY) * Math.min(1, dt * (live ? 16 : 5));
      const blink = !ended && t - hurtAt < 600 && Math.floor(t / 60) % 2 === 0;
      ship.setPosition(SHIP_X, Math.round(shipY)).setAlpha(blink ? 0.35 : 1);
      // A trail behind the rocket: the curve of the last second.
      let prev: { x: number; y: number } | null = null;
      g.lineStyle(1, paletteInt(col), 0.55);
      for (const p of curve.points) {
        const age = tNow - p.time;
        if (age > 1.1 || age < 0) continue;
        const x = SHIP_X - 8 - age * 40;
        const y = Math.max(FLY_TOP, Math.min(FLY_BOTTOM, yOf(p.cents)));
        if (prev) g.lineBetween(prev.x, prev.y, x, y);
        prev = { x, y };
      }
      if (t - passAt < 360 && t >= passAt) {
        const age = t - passAt;
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          g.fillStyle(paletteInt(passColor), 1 - age / 360).fillRect(Math.round(SHIP_X + 10 + Math.cos(a) * age / 6), Math.round(shipY + Math.sin(a) * age / 6), 2, 2);
        }
      }

      // Message line: banner > hint.
      const bannerOn = t < bannerUntil && !ended && banner !== '';
      if (bannerOn) {
        placeText(msg, W / 2, MSG_Y, banner, { scale: 2, color: bannerColor, align: 'center' });
        placeText(sub, W / 2, SUB_Y, bannerSub, { color: 'foam', align: 'center' });
      } else if (t < hintUntil && hint !== '') {
        placeText(msg, W / 2, MSG_Y, '', { scale: 2 });
        placeText(sub, W / 2, SUB_Y, hint, { color: 'amber', align: 'center' });
      } else {
        if (!ended) placeText(msg, W / 2, MSG_Y, '', { scale: 2 });
        placeText(sub, W / 2, SUB_Y, kind ? `${techniqueName(kind)}${live ? '' : ` · empieza en ${noteName(kind.path[0])}`}` : '', { color: 'dim', align: 'center' });
      }

      if (pop && t - pop.born < 900) {
        const px = Math.max(measureText(pop.text) / 2 + 4, Math.min(W - measureText(pop.text) / 2 - 4, pop.x));
        placeText(popText, px, pop.y - Math.round((t - pop.born) / 80), pop.text, { color: pop.color, align: 'center' });
        popText.setAlpha(t - pop.born < 600 ? 1 : 1 - (t - pop.born - 600) / 300);
      } else popText.setAlpha(0);

      hooks.cohete = {
        wave: run.wave,
        waves: WAVES,
        attempt: run.attempt,
        restarts: run.restarts,
        hearts: run.hearts,
        score: run.score,
        combo: run.combo,
        bestCombo: run.bestCombo,
        multiplier: run.multiplier,
        limit: run.limit,
        remaining: !timed && run.live ? run.remaining(tNow) : null,
        gate: kind && li !== null ? { index: li, technique: kind.technique, path: [...kind.path], goals: [...levels], reached: goalsReached(curve, kind) } : null,
        cents: live ? head!.cents : null,
        banner: bannerOn ? banner : '',
        over: ended,
      };
    };
    this.events.on(Phaser.Scenes.Events.UPDATE, redraw);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.events.off(Phaser.Scenes.Events.UPDATE, redraw);
      offs.forEach((f) => f());
      session.dispose();
      hooks.cohete = null;
    });

    hooks.judged = [];
    startWave(1);
    wire(session);
    beginGame(this, { ...data, session }, { manual: true });
    spawnGate(START_DELAY);
    bannerUntil = this.time.now + 2400;
    banner = 'TRAMO 1';
    bannerSub = timed ? 'LAS PUERTAS LLEGAN A TEMPO' : `TIEMPO ${run.limit.toFixed(1)} S POR PUERTA`;
    bannerColor = 'cyan';
    showHud();
  }
}
