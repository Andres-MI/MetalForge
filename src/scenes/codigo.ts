import Phaser from 'phaser';
import { drawText, placeText } from '../art/text';
import { measureText } from '../art/font';
import { addBackground, enterScene, H, profileStore, W } from '../engine/kit';
import { hooks, type FretboardAskHook } from '../engine/hooks';
import { generate, levelLabel } from '../exercises';
import { CodigoRun, LANES, laneFor, MAX_HEARTS, untimedWave, WAVES, type Foe } from '../game/codigo/state';
import { MAX_ON_SCREEN } from '../game/codigo/pace';
import { makeFakeControl } from '../game/fakePlayer';
import { answersOf, askView, heardMessage, heardName, type AskView } from '../game/fretboard/ask';
import { FakeInput } from '../game/input';
import { saveArcadeBest } from '../game/progressBlob';
import { GAMES } from '../game/registry';
import { beginGame, showResults, trackEnergy } from '../game/scene';
import type { GameSession } from '../game/session';
import type { GameSceneData } from '../game/types';
import { INSTRUMENTS } from '../model/instrument';
import type { Exercise } from '../model/exercise';
import { stringNumber } from '../game/chords/names';
import { summarize } from '../scoring/summary';
import type { ScoredTarget } from '../scoring/types';
import { paletteInt, type PaletteKey } from '../ui/palette';
import { panel } from '../game/ui';
import { stringKey } from './fretsDraw';

const SEED_STEP = 7919;
const START_DELAY = 1.6;
/** Playfield: top of the box of an enemy at the top, at the firewall, and the wall itself. */
const TOP_Y = 36;
const LAND_Y = 98;
const BOX_W = 72;
const BOX_H = 20;
const WALL_Y = 131;
const CORE_Y = 134;
const MSG_Y = 154;
const SUB_Y = 163;
const LANE_X = (lane: number) => Math.round(((lane + 0.5) * (W - 8)) / LANES + 4);

interface Pop {
  text: string;
  x: number;
  y: number;
  color: PaletteKey;
  born: number;
}

interface Burst {
  x: number;
  y: number;
  born: number;
  color: PaletteKey;
  fromX: number;
}

/**
 * Código: the ARCADE practice game for note names. Enemies fall like words in a typing game, each with the name of a
 * note on it (and the string or octave when the level asks for one); sound that note and the lowest enemy is destroyed.
 * The one waiting is always the lowest, so a note that belongs to a higher one is just a wrong note for now. Rules and
 * numbers: src/game/codigo/state.ts. Losing every heart repeats the wave with a slower fall instead of leaving.
 */
export class CodigoScene extends Phaser.Scene {
  constructor() {
    super('codigo');
  }

  create(data: GameSceneData): void {
    enterScene(this, 'codigo');
    addBackground(this);
    const store = profileStore(this);
    const def = GAMES[data.params.gameId];
    const baseSeed = data.params.seed ?? 1;
    const inst = INSTRUMENTS[data.exercise.instrument];
    const run = new CodigoRun(data.level, inst.id);

    let session: GameSession = data.session;
    let plan!: Exercise;
    let offs: (() => void)[] = [];
    let pending: 'next' | 'fail' | null = null;
    let skipping = 0;
    let ended = false;
    let banner = '';
    let bannerSub = '';
    let bannerColor: PaletteKey = 'amber';
    let bannerUntil = 0;
    let wrongText = '';
    let wrongUntil = 0;
    let heard = '';
    let pop: Pop | null = null;
    let burst: Burst | null = null;
    let hurtAt = -1e9;
    let hurtLane = 0;
    /** Final results of completed waves; if none was completed the results use every attempt instead. */
    const completed: ScoredTarget[] = [];
    const attempted: ScoredTarget[] = [];
    const views = new Map<number, AskView>();

    const seedOf = (wave: number) => baseSeed + (wave - 1) * SEED_STEP;
    const exerciseOf = (wave: number) => untimedWave(wave === 1 ? data.exercise : generate(data.skill, { instrument: inst.id, level: data.level, seed: seedOf(wave), length: def.length }));
    const now = () => session.input.now();
    const viewOf = (index: number): AskView => {
      let v = views.get(index);
      if (!v) views.set(index, (v = askView(inst.id, plan.targets[index])));
      return v;
    };
    const boxY = (f: Foe) => Math.round(TOP_Y + run.progress(f, now()) * (LAND_Y - TOP_Y));

    // ---- static layout ----
    drawText(this, 8, 8, 'CÓDIGO', { scale: 2, color: def.accent, depth: 10 });
    const scoreText = drawText(this, W / 2, 8, '0', { scale: 2, color: 'foam', align: 'center', depth: 10 });
    const comboText = drawText(this, W / 2, 26, '', { color: 'dim', align: 'center', depth: 10 });
    drawText(this, W - 8, 8, `NIVEL ${data.level}`, { color: 'foam', align: 'right', depth: 10 });
    const waveText = drawText(this, W - 8, 18, '', { color: 'dim', align: 'right', depth: 10 });
    const fallText = drawText(this, W - 8, 28, '', { color: 'dim', align: 'right', depth: 10 });
    drawText(this, 8, H - 9, levelLabel('fretboard', data.level, inst.id), { color: 'dim', depth: 10 });
    const hearts = Array.from({ length: MAX_HEARTS }, (_, i) => this.add.image(8 + i * 10, 24, 'heart').setOrigin(0, 0).setDepth(10));
    const msg = drawText(this, W / 2, MSG_Y, '', { color: 'foam', align: 'center', depth: 10 });
    const sub = drawText(this, W / 2, SUB_Y, '', { color: 'foam', align: 'center', depth: 10 });
    const bannerBig = drawText(this, W / 2, 70, '', { scale: 2, color: 'amber', align: 'center', depth: 11 });
    drawText(this, W - 8, H - 9, 'Esc salir', { color: 'dim', align: 'right', depth: 10 });
    const popText = drawText(this, 0, 0, '', { color: 'lime', align: 'center', depth: 12 });
    const back = this.add.graphics().setDepth(3);
    const boxG = this.add.graphics().setDepth(5);
    const g = this.add.graphics().setDepth(9);
    const cores = Array.from({ length: LANES }, (_, lane) => this.add.sprite(LANE_X(lane), CORE_Y, 'core').setOrigin(0.5, 0).setDepth(4).play('core'));
    const sprites = Array.from({ length: MAX_ON_SCREEN }, () => this.add.sprite(0, 0, 'glitch').setOrigin(0, 0).setDepth(7).setVisible(false).play('glitch'));
    const names = Array.from({ length: MAX_ON_SCREEN }, () => drawText(this, 0, 0, '', { scale: 2, color: 'foam', depth: 8 }));
    const chips = Array.from({ length: MAX_ON_SCREEN }, () => drawText(this, 0, 0, '', { color: 'dim', align: 'center', depth: 8 }));

    const showHud = () => {
      placeText(scoreText, W / 2, 8, String(run.score), { scale: 2, color: 'foam', align: 'center' });
      const m = run.multiplier;
      placeText(comboText, W / 2, 26, `RACHA ${run.combo}  ·  x${m}`, { color: m >= 4 ? 'lime' : m >= 2 ? 'cyan' : 'foam', align: 'center' });
      placeText(waveText, W - 8, 18, `OLEADA ${run.wave}/${WAVES}`, { color: 'dim', align: 'right' });
      placeText(fallText, W - 8, 28, `CAÍDA ${run.fall.toFixed(1)} S`, { color: 'dim', align: 'right' });
      hearts.forEach((h, i) => h.setTexture(i < run.hearts ? 'heart' : 'heart-empty'));
    };
    const popAt = (x: number, y: number, text: string, color: PaletteKey) => {
      pop = { text, x, y, color, born: this.time.now };
    };

    // ---- waves ----
    const spawnFoe = () => {
      const foe = run.spawn(now());
      viewOf(foe.index);
    };

    const wire = (s: GameSession) => {
      offs.forEach((f) => f());
      offs = [
        s.on('wrongAttempt', (r) => onWrong(s, r)),
        s.on('targetResolved', (r) => onResolved(s, r)),
        s.on('finished', (_summary, results) => onFinished(s, results)),
        trackEnergy(this, s),
      ];
      hooks.fake = s.input instanceof FakeInput ? makeFakeControl(s, s.input) : null;
    };

    const startWave = (wave: number) => {
      plan = exerciseOf(wave);
      views.clear();
      skipping = 0;
      wrongText = '';
      run.begin(plan.targets.length, now(), START_DELAY);
    };

    const onWrong = (s: GameSession, r: ScoredTarget) => {
      if (s !== session || ended || pending) return;
      const midi = r.heard?.[0];
      const low = run.lowest;
      if (midi === undefined || !low) return;
      if (!run.wrong(now())) return;
      const want = viewOf(low.index);
      heard = heardName(midi, want.flat);
      const other = run.field.slice(1).find((f) => viewOf(f.index).pc === ((midi % 12) + 12) % 12);
      const sameName = want.octave !== null && ((midi % 12) + 12) % 12 === want.pc;
      wrongText = other ? `Esa es la de arriba: primero ${want.big}` : sameName ? heardMessage(want, midi) : `${heardMessage(want, midi)}: ahora ${want.name}`;
      wrongUntil = this.time.now + 2000;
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
      if (pending || r.judgement !== 'hit') return;
      const lane = laneFor(r.index, run.wave);
      const res = run.kill(r.index, now());
      if (!res) return;
      const y = Math.round(TOP_Y + res.progress * (LAND_Y - TOP_Y));
      burst = { x: LANE_X(lane), y: y + BOX_H / 2, born: this.time.now, color: res.clean ? 'lime' : 'amber', fromX: LANE_X(lane) };
      popAt(LANE_X(lane), y + BOX_H / 2, `+${res.points}`, res.clean ? 'lime' : 'amber');
      wrongText = '';
      showHud();
    };

    const onFinished = (s: GameSession, results: ScoredTarget[]) => {
      if (s !== session || ended || pending) return;
      completed.push(...results);
      const end = run.completeWave();
      showHud();
      if (end.over) finishRun();
      else pending = 'next';
    };

    const landNow = () => {
      const low = run.lowest!;
      const lane = laneFor(low.index, run.wave);
      const failed = run.land(now());
      hurtAt = this.time.now;
      hurtLane = lane;
      this.cameras.main.flash(120, 255, 63, 180, false);
      this.cameras.main.shake(140, 0.006);
      popAt(LANE_X(lane), WALL_Y - 22, 'FALLO', 'magenta');
      showHud();
      if (failed) {
        pending = 'fail';
        return;
      }
      skipping++;
      session.skipCurrent();
    };

    const finishRun = () => {
      if (ended) return;
      ended = true;
      banner = '';
      sprites.forEach((s) => s.setVisible(false));
      const pool = completed.length ? completed : attempted;
      const summary = summarize(pool, Math.max(1, pool.length), false, 0);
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
      burst = null;
      startWave(run.wave);
      session = session.spawn(plan);
      wire(session);
      session.start();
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
        bannerSub = `MÁS TIEMPO: ${f.fall.toFixed(1)} S DE CAÍDA`;
        bannerColor = 'amber';
      } else {
        banner = `OLEADA ${run.wave}`;
        bannerSub = `CAÍDA ${run.fall.toFixed(1)} S`;
        bannerColor = 'cyan';
      }
      switchWave();
      showHud();
    };

    // ---- drawing ----
    const redraw = () => {
      step();
      const t = this.time.now;
      const tNow = now();
      if (!ended && !pending) {
        while (run.spawnDue(tNow)) spawnFoe();
        if (run.landed(tNow)) landNow();
      }

      back.clear();
      g.clear();
      boxG.clear();
      // Lanes (very faint), the firewall and the machines it protects.
      for (let lane = 0; lane < LANES; lane++) {
        back.fillStyle(paletteInt('cyan'), 0.035).fillRect(LANE_X(lane) - BOX_W / 2 - 2, TOP_Y - 2, BOX_W + 4, WALL_Y - TOP_Y + 2);
      }
      const dash = Math.floor(t / 90) % 6;
      for (let x = -dash; x < W; x += 6) g.fillStyle(paletteInt('cyan'), 0.8).fillRect(Math.max(0, x), WALL_Y, Math.min(4, W - Math.max(0, x)), 1);
      g.fillStyle(paletteInt('cyan'), 0.12).fillRect(0, WALL_Y - 2, W, 5);
      cores.forEach((c, lane) => c.setAlpha(!ended && t - hurtAt < 500 && lane === hurtLane && Math.floor(t / 60) % 2 === 0 ? 0.3 : 1));
      if (!ended && t - hurtAt < 300) g.fillStyle(paletteInt('magenta'), 0.5 * (1 - (t - hurtAt) / 300)).fillRect(LANE_X(hurtLane) - 34, WALL_Y - 2, 68, 5);

      const live = ended ? [] : run.field;
      sprites.forEach((spr, k) => {
        const f = live[k];
        const nm = names[k];
        const chip = chips[k];
        if (!f) {
          spr.setVisible(false);
          placeText(nm, 0, 0, '', { scale: 2 });
          placeText(chip, 0, 0, '', {});
          return;
        }
        const v = viewOf(f.index);
        const lane = laneFor(f.index, run.wave);
        const cx = LANE_X(lane);
        const y = boxY(f);
        const col: PaletteKey = v.string !== null ? stringKey(v.string) : 'cyan';
        const low = k === 0;
        const p = run.progress(f, tNow);
        const urgent = low && p > 0.75;
        panel(boxG, cx - BOX_W / 2, y, BOX_W, BOX_H, low ? col : 'dim', 'abyss', low ? 0.95 : 0.8);
        spr.setVisible(true).setPosition(cx - BOX_W / 2 + 2, y + 2).setTint(paletteInt(col)).setAlpha(low ? 1 : 0.7);
        placeText(nm, cx - BOX_W / 2 + 20, y + 4 + 2, v.name, { scale: 2, color: 'foam' });
        const chipText = v.string !== null ? `cuerda ${stringNumber(inst.id, v.string)}` : v.octave !== null ? `octava ${v.octave}` : '';
        placeText(chip, cx, y + BOX_H + 3, chipText, { color: low ? col : 'dim', align: 'center' });
        if (low) {
          // Reticle on the one that is waiting; red when it is about to land.
          const rc: PaletteKey = urgent ? 'magenta' : 'lime';
          g.lineStyle(1, paletteInt(rc), 0.9);
          g.strokeRect(cx - BOX_W / 2 - 2.5, y - 2.5, BOX_W + 5, BOX_H + 5);
          g.fillStyle(paletteInt(col), 0.5).fillRect(cx, WALL_Y - 8, 1, 7);
        }
      });

      // Kill: a laser from the machine of the lane, then a burst of pixels.
      if (burst) {
        const age = t - burst.born;
        if (age < 360) {
          const u = age / 360;
          g.lineStyle(2, paletteInt('cyan'), 1 - u).lineBetween(burst.fromX, CORE_Y, burst.x, burst.y);
          g.lineStyle(1, paletteInt('foam'), 1 - u).lineBetween(burst.fromX, CORE_Y, burst.x, burst.y);
          for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2;
            g.fillStyle(paletteInt(i % 2 ? burst.color : 'foam'), 1 - u).fillRect(Math.round(burst.x + Math.cos(a) * age / 7), Math.round(burst.y + Math.sin(a) * age / 9), 2, 2);
          }
        } else burst = null;
      }

      // Message line: banner > wrong hint > what the lowest enemy asks (always spelled out).
      const bannerOn = t < bannerUntil && !ended && banner !== '';
      const wrongOn = !ended && t < wrongUntil && wrongText !== '';
      const low = !ended && !pending ? run.lowest : null;
      const lowView = low ? viewOf(low.index) : null;
      if (bannerOn) {
        placeText(bannerBig, W / 2, 62, banner, { scale: 2, color: bannerColor, align: 'center' });
        placeText(msg, W / 2, MSG_Y, bannerSub, { color: 'foam', align: 'center' });
        placeText(sub, W / 2, SUB_Y, '', {});
      } else {
        placeText(bannerBig, W / 2, 62, '', { scale: 2 });
        if (ended) placeText(msg, W / 2, MSG_Y, 'FIN', { color: 'cyan', align: 'center' });
        else placeText(msg, W / 2, MSG_Y, lowView ? `Toca ${lowView.big}  ·  ${lowView.detail}` : '', { color: lowView && lowView.string !== null ? stringKey(lowView.string) : 'foam', align: 'center' });
        placeText(sub, W / 2, SUB_Y, wrongOn ? wrongText : '', { color: 'amber', align: 'center' });
      }

      if (pop && t - pop.born < 900) {
        const px = Math.max(measureText(pop.text) / 2 + 4, Math.min(W - measureText(pop.text) / 2 - 4, pop.x));
        placeText(popText, px, pop.y - Math.round((t - pop.born) / 110), pop.text, { color: pop.color, align: 'center' });
        popText.setAlpha(t - pop.born < 600 ? 1 : 1 - (t - pop.born - 600) / 300);
      } else popText.setAlpha(0);

      const askHook = (f: Foe): FretboardAskHook => {
        const v = viewOf(f.index);
        return { name: v.big, detail: v.detail, string: v.string, pc: v.pc, octave: v.octave, answers: answersOf(inst.id, plan.targets[f.index], data.level) };
      };
      hooks.codigo = {
        wave: run.wave,
        waves: WAVES,
        attempt: run.attempt,
        restarts: run.restarts,
        hearts: run.hearts,
        score: run.score,
        combo: run.combo,
        bestCombo: run.bestCombo,
        multiplier: run.multiplier,
        fall: run.fall,
        foes: live.map((f) => ({ index: f.index, progress: run.progress(f, tNow), x: LANE_X(laneFor(f.index, run.wave)), y: boxY(f), ask: askHook(f) })),
        heard,
        banner: bannerOn ? banner : '',
        msg: wrongOn ? wrongText : '',
        over: ended,
      };
    };
    this.events.on(Phaser.Scenes.Events.UPDATE, redraw);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.events.off(Phaser.Scenes.Events.UPDATE, redraw);
      offs.forEach((f) => f());
      session.dispose();
      hooks.codigo = null;
    });

    // Wave 1: the launcher's session was built for the generated exercise; the Judge needs the wave without clock.
    hooks.judged = [];
    startWave(1);
    const first = data.session.spawn(plan);
    data.session.release();
    session = first;
    wire(session);
    beginGame(this, { ...data, session }, { manual: true });
    bannerUntil = this.time.now + 2400;
    banner = 'OLEADA 1';
    bannerSub = `CAÍDA ${run.fall.toFixed(1)} S`;
    bannerColor = 'cyan';
    showHud();
  }
}
