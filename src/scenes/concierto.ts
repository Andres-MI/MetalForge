import Phaser from 'phaser';
import { measureText } from '../art/font';
import { drawText, placeText } from '../art/text';
import { hooks } from '../engine/hooks';
import { addBackground, enterScene, H, profileStore, W } from '../engine/kit';
import { generate } from '../exercises';
import { chordFeedback } from '../game/chords/feedback';
import { makeFakeControl } from '../game/fakePlayer';
import { ConciertoRun, MAX_ENERGY, STAGES, stageIndex } from '../game/concierto/state';
import { FakeInput } from '../game/input';
import { saveArcadeBest } from '../game/progressBlob';
import { GAMES } from '../game/registry';
import { playBuffer } from '../game/scales/backing';
import { beginGame, showResults, trackEnergy } from '../game/scene';
import type { GameSession } from '../game/session';
import { echoKick, KICK_VOLUME, renderKickTrack } from '../game/strumming/kick';
import { kickBeats } from '../game/strumming/pattern';
import type { GameSceneData } from '../game/types';
import type { Exercise } from '../model/exercise';
import { INSTRUMENTS, noteName } from '../model/instrument';
import { summarize } from '../scoring/summary';
import type { ScoredTarget } from '../scoring/types';
import { paletteInt, STRING_COLOR_KEYS, type PaletteKey } from '../ui/palette';
import { drawMiniChord } from './chordsDraw';
import { drawBassTab, StrokeLane } from './strummingDraw';

const SEED_STEP = 7919;
const LANE_Y = 40;
const HIT_X = 92;
const PX_BEAT = 34;
const FLOOR_Y = 150;
const FANS = 32;

/**
 * Concierto: the ARCADE practice game of strumming. Same Exercise as Compás (a progression with a strumming pattern), but it is a
 * gig: strumming on the beat fills the crowd's energy, a clean chord change fires the lights and the venue grows with the energy
 * (garage -> bar -> hall -> stadium). Rules: src/game/concierto/state.ts. When the crowd leaves (energy 0) the same song restarts
 * slower; it never goes back to the menu. Only the moment of each stroke and the chord are judged: the down/up arrows are a guide.
 */
export class ConciertoScene extends Phaser.Scene {
  constructor() {
    super('concierto');
  }

  create(data: GameSceneData): void {
    enterScene(this, 'concierto');
    addBackground(this);
    const store = profileStore(this);
    const def = GAMES[data.params.gameId];
    const baseSeed = data.params.seed ?? 1;
    const inst = INSTRUMENTS[data.exercise.instrument];
    const isBass = inst.id !== 'guitar';
    const run = new ConciertoRun(data.exercise.bpm ?? 60);

    let session: GameSession = data.session;
    let ex: Exercise = data.exercise;
    let lane = new StrokeLane(this, ex, { y: LANE_Y, hitX: HIT_X, pxBeat: PX_BEAT, kick: isBass, left: 84 });
    let offs: (() => void)[] = [];
    let pending: 'next' | 'fail' | null = null;
    let ended = false;
    let banner = '';
    let bannerSub = '';
    let bannerColor: PaletteKey = 'cyan';
    let bannerUntil = 0;
    let pop: { text: string; color: PaletteKey; born: number } | null = null;
    let lightsAt = -1e9;
    let stageFlash = -1e9;
    let strokeKick = -1e9;
    let rockerFrame = 0;
    let backing: { stop(): void } | null = null;
    /** Segments (chord ordinals) whose chord stroke failed: the other strokes over them score nothing. */
    const offChord = new Set<number>();
    const attempted: ScoredTarget[] = [];
    const completed: ScoredTarget[] = [];

    const seedOf = (round: number) => baseSeed + (round - 1) * SEED_STEP;
    const segs = () => lane.segments;
    const segNameAt = (beat: number) => segs()[lane.segmentAt(beat + 0.25)];

    // ---- static layout ----
    drawText(this, 8, 6, 'CONCIERTO', { scale: 2, color: def.accent, depth: 10 });
    const scoreText = drawText(this, W - 8, 6, '0', { scale: 2, color: 'foam', align: 'right', depth: 10 });
    const levelText = drawText(this, 8, 24, '', { color: 'dim', depth: 10 });
    const comboText = drawText(this, W / 2, 24, '', { color: 'dim', align: 'center', depth: 10 });
    const roundText = drawText(this, W - 8, 24, '', { color: 'dim', align: 'right', depth: 10 });
    const stageText = drawText(this, W - 8, 100, '', { color: 'cyan', align: 'right', depth: 11 });
    drawText(this, W / 2, H - 10, isBass ? 'Usa AURICULARES por el bombo. Esc salir' : 'A tiempo llena la sala. Limpio = luces. Esc salir', { color: isBass ? 'amber' : 'dim', align: 'center', depth: 11 });
    const chordName = drawText(this, 10, LANE_Y + 6, '', { scale: 2, color: 'foam', depth: 11 });
    const bannerBig = drawText(this, W / 2, 101, '', { scale: 2, color: 'cyan', align: 'center', depth: 14 });
    const bannerSmall = drawText(this, W / 2, 118, '', { color: 'foam', align: 'center', depth: 14 });
    const popText = drawText(this, HIT_X, LANE_Y + 57, '', { color: 'lime', align: 'center', depth: 14 });
    const msgText = drawText(this, W / 2, 143, '', { color: 'amber', align: 'center', depth: 14 });
    const neon = drawText(this, 52, 112, 'BAR', { scale: 2, color: 'magenta', depth: 3 });
    const stageWho = this.add.sprite(W / 2, FLOOR_Y, isBass ? 'rocker-bass' : 'rocker-guitar').setOrigin(0.5, 1).setScale(2).setDepth(5);
    stageWho.anims.stop();
    stageWho.setFrame('f0');
    this.add.image(W / 2 - 48, FLOOR_Y, 'amp').setOrigin(0.5, 1).setScale(2).setDepth(4);
    const rightProp = isBass ? this.add.sprite(W / 2 + 46, FLOOR_Y, 'drum-kick').setOrigin(0.5, 1).setScale(2).setDepth(4) : this.add.image(W / 2 + 48, FLOOR_Y, 'amp').setOrigin(0.5, 1).setScale(2).setDepth(4);
    if (rightProp instanceof Phaser.GameObjects.Sprite) {
      rightProp.anims.stop();
      rightProp.setFrame('f0');
    }
    // Fans: filled from the middle outwards as the energy grows.
    const slots = Array.from({ length: FANS }, (_, i) => ({ row: i % 2, x: 8 + Math.floor(i / 2) * 19 + (i % 2) * 9 }));
    slots.sort((a, b) => Math.abs(a.x - W / 2) - Math.abs(b.x - W / 2));
    const fans = slots.map((s, i) => {
      const f = this.add.sprite(s.x + 8, s.row === 0 ? H - 2 : H - 11, 'fan').setOrigin(0.5, 1).setScale(2).setDepth(s.row === 0 ? 7 : 6).setVisible(false);
      f.anims.stop();
      f.setFrame('f0');
      f.setTint(paletteInt(STRING_COLOR_KEYS[i % STRING_COLOR_KEYS.length]));
      return f;
    });
    const back = this.add.graphics().setDepth(2);
    const front = this.add.graphics().setDepth(12);
    const hud = this.add.graphics().setDepth(10);

    // ---- helpers ----
    const say = (text: string, sub: string, color: PaletteKey, ms = 2400) => {
      banner = text;
      bannerSub = sub;
      bannerColor = color;
      bannerUntil = this.time.now + ms;
    };
    const showHud = () => {
      placeText(scoreText, W - 8, 6, String(run.score), { scale: 2, color: 'foam', align: 'right' });
      const m = run.multiplier;
      placeText(comboText, W / 2, 24, `RACHA ${run.combo}  ·  x${m}`, { color: m >= 4 ? 'lime' : m >= 2 ? 'cyan' : 'foam', align: 'center' });
      placeText(levelText, 8, 24, `NIVEL ${data.level}  ${run.bpm} BPM`, { color: 'dim' });
      placeText(roundText, W - 8, 24, `CANCIÓN ${run.round}/3`, { color: 'dim', align: 'right' });
    };

    const makeExercise = (round: number): Exercise => {
      const e = generate(data.skill, { instrument: inst.id, level: data.level, seed: seedOf(round), length: def.length });
      return { ...e, bpm: run.bpm };
    };

    const playKick = () => {
      backing?.stop();
      backing = null;
      const ctx = session.input.context;
      if (isBass && ctx) {
        try {
          backing = playBuffer(ctx, renderKickTrack(kickBeats(ex), ex.bpm ?? 60, ctx.sampleRate), session.clock.beat0Time, KICK_VOLUME);
        echoKick(session.gate, ex, session.clock.beat0Time, session.input.outputLatency());
        } catch {
          backing = null;
        }
      }
    };

    const onResolved = (s: GameSession, r: ScoredTarget) => {
      if (s !== session || ended || pending) return;
      attempted.push(r);
      hooks.judged.push({ index: r.index, judgement: r.judgement, deltaMs: Math.round(r.delta * 1000) });
      lane.setResult(r.index, r.judgement, this.time.now);
      const stroke = lane.strokes[r.index];
      const seg = segs()[lane.segmentAt(stroke.beat)];
      const accepted = r.judgement === 'hit' || r.judgement === 'early' || r.judgement === 'late';
      let clean = false;
      if (stroke.first) clean = isBass ? r.judgement === 'hit' : !!r.chord && chordFeedback(seg.name, r.chord, accepted).clean;
      if (stroke.first && !isBass && !accepted) offChord.add(stroke.segment);
      const res = run.resolve(r.judgement, { chordStroke: stroke.first, change: !!seg.from && seg.from !== seg.name, clean, offChord: !stroke.first && offChord.has(stroke.segment) });
      strokeKick = this.time.now;
      rockerFrame = 1 - rockerFrame;
      stageWho.setFrame(`f${rockerFrame}`);
      if (res.outcome === 'lights') {
        lightsAt = this.time.now;
        pop = { text: `LUCES +${res.points}`, color: 'amber', born: this.time.now };
        this.cameras.main.flash(110, 255, 154, 61, false);
      } else if (res.outcome === 'clean') pop = { text: `+${res.points}`, color: 'lime', born: this.time.now };
      else if (res.outcome === 'muffled') pop = { text: 'SIN ACORDE', color: 'violet', born: this.time.now };
      else if (res.outcome === 'clumsy') pop = { text: r.judgement === 'late' ? 'TARDE' : 'PRONTO', color: 'amber', born: this.time.now };
      else {
        pop = { text: r.judgement === 'wrong' ? (stroke.first ? 'OTRO ACORDE' : 'OTRA NOTA') : 'SIN GOLPE', color: 'magenta', born: this.time.now };
        if (r.judgement === 'wrong' && !isBass && r.chord) {
          const f = chordFeedback(seg.name, r.chord, false);
          msgText.setData('until', this.time.now + 1800);
          placeText(msgText, W / 2, 143, f.missingText || f.foreignText, { color: 'amber', align: 'center' });
        } else if (r.judgement === 'wrong' && isBass && r.heard?.[0] !== undefined) {
          msgText.setData('until', this.time.now + 1800);
          placeText(msgText, W / 2, 143, `Tocaste ${noteName(r.heard[0])}`, { color: 'amber', align: 'center' });
        }
        this.cameras.main.shake(70, 0.003);
      }
      if (res.stageTo > res.stageFrom) {
        stageFlash = this.time.now;
        say(`¡${STAGES[res.stageTo].label}!`, 'El público crece', 'lime', 2200);
      } else if (res.stageTo < res.stageFrom) say(`VUELVES AL ${STAGES[res.stageTo].label}`, 'Recupera al público', 'violet', 1800);
      if (res.roundFailed) pending = 'fail';
      showHud();
    };

    const wire = (s: GameSession) => {
      offs.forEach((f) => f());
      offs = [
        s.on('targetResolved', (r) => onResolved(s, r)),
        s.on('finished', (_sum, results) => {
          if (s !== session || ended || pending) return;
          completed.push(...results);
          pending = 'next';
        }),
        trackEnergy(this, s),
      ];
      hooks.fake = s.input instanceof FakeInput ? makeFakeControl(s, s.input) : null;
    };

    const startRound = () => {
      ex = makeExercise(run.round);
      offChord.clear();
      lane.destroy();
      lane = new StrokeLane(this, ex, { y: LANE_Y, hitX: HIT_X, pxBeat: PX_BEAT, kick: isBass, left: 84 });
      session = session.spawn(ex);
      wire(session);
      session.start();
      playKick();
      pop = null;
      showHud();
    };

    const finishRun = () => {
      if (ended) return;
      ended = true;
      backing?.stop();
      say('FIN DEL CONCIERTO', `${STAGES[run.peakStage].label} · ${run.lights} luces`, 'lime', 5000);
      const pool = completed.length ? completed : attempted;
      const summary = summarize(pool, Math.max(1, pool.length), true, 0);
      const open = (previousBest: number, newBest: boolean) => {
        if (!this.scene.isActive()) return;
        showResults(this, { params: data.params, mode: data.mode, level: data.level, skill: data.skill, summary, arcade: { score: run.score, bestCombo: run.bestCombo, previousBest, newBest } });
      };
      saveArcadeBest(store, inst.id, def.id, data.level, { score: run.score, bestCombo: run.bestCombo }).then(
        (b) => open(b.previousBest, b.newBest),
        () => open(0, false),
      );
    };

    const step = () => {
      if (ended || !pending) return;
      const what = pending;
      pending = null;
      session.release();
      backing?.stop();
      backing = null;
      if (session.input instanceof FakeInput) session.input.clearPending();
      if (what === 'fail') {
        const f = run.failRound();
        showHud();
        if (f.over) {
          finishRun();
          return;
        }
        say('Otra vez, más despacio', `EL PÚBLICO SE FUE · TEMPO ${f.bpm} BPM`, 'amber', 2800);
      } else {
        const end = run.completeRound();
        showHud();
        if (end.over) {
          finishRun();
          return;
        }
        say(`CANCIÓN ${run.round}`, `TEMPO ${run.bpm} BPM${end.bonus ? `  ·  PERFECTA +${end.bonus}` : ''}`, 'cyan', 2600);
      }
      startRound();
    };

    // ---- drawing ----
    const hash = (n: number) => {
      const x = Math.sin(n * 127.1) * 43758.5453;
      return x - Math.floor(x);
    };

    const drawVenue = (t: number, beat: number) => {
      const st = stageIndex(run.energy);
      back.clear();
      front.clear();
      const top = 98;
      back.fillStyle(paletteInt('abyss'), 0.55).fillRect(0, top, W, H - top);
      // Walls and props per venue.
      if (st === 0) {
        for (let y = top, row = 0; y < FLOOR_Y; y += 8, row++) for (let x = (row % 2) * 8 - 8; x < W; x += 16) back.fillStyle(paletteInt('deep'), 0.9).fillRect(x, y, 15, 7);
        back.fillStyle(paletteInt('water'), 0.9).fillRect(112, top + 6, 96, FLOOR_Y - top - 6);
        for (let y = top + 10; y < FLOOR_Y; y += 6) back.fillStyle(paletteInt('deep'), 1).fillRect(112, y, 96, 1);
        const glow = 0.5 + 0.2 * Math.sin(t / 300);
        back.fillStyle(paletteInt('amber'), glow * 0.35).fillCircle(160, top + 6, 11).fillStyle(paletteInt('amber'), 1).fillCircle(160, top + 6, 3);
        back.fillStyle(paletteInt('dim'), 1).fillRect(160, top - 4, 1, 6);
      } else if (st === 1) {
        back.fillStyle(paletteInt('deep'), 0.95).fillRect(0, top, W, FLOOR_Y - top);
        for (let i = 0; i < 9; i++) back.fillStyle(paletteInt(STRING_COLOR_KEYS[i % 6]), 0.8).fillRect(8 + i * 7, top + 14 + (i % 2) * 4, 4, 9);
        back.fillStyle(paletteInt('water'), 1).fillRect(4, top + 24, 70, 2);
        back.fillStyle(paletteInt('water'), 1).fillRect(100, FLOOR_Y - 4, 120, 4);
        for (let i = 0; i < 2; i++) {
          const cx = 120 + i * 80 + Math.round(Math.sin(t / 500 + i) * 8);
          back.fillStyle(paletteInt(i ? 'cyan' : 'magenta'), 0.16).fillTriangle(cx, top, cx - 24, FLOOR_Y, cx + 24, FLOOR_Y);
        }
      } else if (st === 2) {
        back.fillStyle(paletteInt('deep'), 0.95).fillRect(0, top, W, FLOOR_Y - top);
        for (let x = 0; x < 56; x += 7) {
          back.fillStyle(paletteInt(x % 14 === 0 ? 'violet' : 'magenta'), 0.85).fillRect(x, top, 6, FLOOR_Y - top);
          back.fillStyle(paletteInt(x % 14 === 0 ? 'violet' : 'magenta'), 0.85).fillRect(W - 56 + x, top, 6, FLOOR_Y - top);
        }
        back.fillStyle(paletteInt('water'), 1).fillRect(70, FLOOR_Y - 6, 180, 6);
        for (let i = 0; i < 3; i++) {
          const cx = 120 + i * 40 + Math.round(Math.sin(t / 420 + i * 2) * 18);
          const col: PaletteKey = (['cyan', 'magenta', 'lime'] as const)[i];
          back.fillStyle(paletteInt(col), 0.2).fillTriangle(cx, top, cx - 30, FLOOR_Y, cx + 30, FLOOR_Y);
        }
      } else {
        back.fillStyle(paletteInt('deep'), 0.95).fillRect(0, top, W, FLOOR_Y - top);
        back.fillStyle(paletteInt('abyss'), 1).fillRect(84, top + 4, 152, 34).lineStyle(1, paletteInt('violet'), 1).strokeRect(84.5, top + 4.5, 151, 33);
        for (let i = 0; i < 24; i++) {
          const h = 3 + Math.round((0.35 + 0.65 * hash(Math.floor(t / 120) + i * 3.1)) * 26 * (0.4 + run.energy / 160));
          back.fillStyle(paletteInt(STRING_COLOR_KEYS[i % 6]), 1).fillRect(88 + i * 6, top + 36 - h, 4, h);
        }
        for (const tx of [10, W - 22]) {
          back.fillStyle(paletteInt('water'), 1).fillRect(tx + 5, top + 6, 2, FLOOR_Y - top - 6);
          for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) back.fillStyle(paletteInt('foam'), 0.6 + 0.4 * Math.sin(t / 200 + r + c)).fillRect(tx + c * 4, top + 6 + r * 5, 3, 3);
        }
        back.fillStyle(paletteInt('water'), 1).fillRect(60, FLOOR_Y - 6, 200, 6);
        for (let i = 0; i < 5; i++) {
          const cx = 40 + i * 60 + Math.round(Math.sin(t / 360 + i * 1.3) * 22);
          back.fillStyle(paletteInt(STRING_COLOR_KEYS[(i + 1) % 6]), 0.17).fillTriangle(cx, top, cx - 26, FLOOR_Y, cx + 26, FLOOR_Y);
        }
        // Fireworks over the stadium.
        const fw = Math.floor(t / 900);
        const age = (t % 900) / 900;
        const fx = 40 + hash(fw) * 240;
        const fy = top + 8 + hash(fw + 9) * 14;
        for (let k = 0; k < 10; k++) {
          const a = (k / 10) * Math.PI * 2;
          front.fillStyle(paletteInt(STRING_COLOR_KEYS[fw % 6]), 1 - age).fillRect(Math.round(fx + Math.cos(a) * 14 * age), Math.round(fy + Math.sin(a) * 14 * age), 2, 2);
        }
      }
      neon.setVisible(st === 1);
      if (st === 1) placeText(neon, 244, top + 8, 'BAR', { scale: 2, color: Math.floor(t / 600) % 7 === 0 ? 'dim' : 'magenta' });
      // Floor.
      back.fillStyle(paletteInt('water'), 1).fillRect(0, FLOOR_Y, W, 1);
      // The lights: sweeping beams for a moment after a clean change.
      const la = t - lightsAt;
      if (la < 1500) {
        const k = 1 - la / 1500;
        for (let i = 0; i < 4; i++) {
          const cx = 40 + i * 80 + Math.round(Math.sin(t / 140 + i) * 30);
          front.fillStyle(paletteInt(STRING_COLOR_KEYS[(i + 2) % 6]), 0.34 * k).fillTriangle(cx, 96, cx - 40, H, cx + 40, H);
        }
        front.fillStyle(paletteInt('amber'), 0.1 * k).fillRect(0, 96, W, H - 96);
      }
      if (t - stageFlash < 500) front.fillStyle(paletteInt('lime'), 0.2 * (1 - (t - stageFlash) / 500)).fillRect(0, 96, W, H - 96);
      // Band and crowd.
      const bounce = Math.abs(Math.sin(beat * Math.PI)) * (0.5 + run.energy / 100);
      stageWho.setY(FLOOR_Y - Math.round(bounce * 1.5));
      const n = Math.round((run.energy / MAX_ENERGY) * FANS);
      fans.forEach((f, i) => {
        const on = i < n;
        f.setVisible(on);
        if (!on) return;
        const up = (Math.floor(beat * 2) + i) % 2 === 0 && run.energy > 20;
        f.setFrame(up ? 'f1' : 'f0');
        const base = slots[i].row === 0 ? H - 2 : H - 11;
        f.setY(base - (up ? Math.round(1 + run.energy / 50) : 0));
      });
      if (rightProp instanceof Phaser.GameObjects.Sprite) rightProp.setFrame(t - strokeKick < 120 || Math.floor(beat) % 2 === 0 && beat % 1 < 0.15 ? 'f1' : 'f0');
    };

    const redraw = () => {
      step();
      const t = this.time.now;
      const beat = session.beat();
      lane.draw(beat, t);
      drawVenue(t, beat);
      hud.clear();
      hud.fillStyle(paletteInt('abyss'), 0.8).fillRect(0, H - 13, W, 13);
      // Crowd energy bar with the thresholds of each venue.
      const bx = 8;
      const bw = W - 16;
      hud.fillStyle(paletteInt('abyss'), 0.9).fillRect(bx - 1, 31, bw + 2, 7);
      const stg = stageIndex(run.energy);
      const col: PaletteKey = (['violet', 'cyan', 'lime', 'amber'] as const)[stg];
      hud.fillStyle(paletteInt(col), 1).fillRect(bx, 32, Math.round((bw * run.energy) / MAX_ENERGY), 5);
      for (const s of STAGES.slice(1)) hud.fillStyle(paletteInt('foam'), 0.8).fillRect(bx + Math.round((bw * s.from) / MAX_ENERGY), 31, 1, 7);
      // Current chord at the left of the lane.
      const seg = segNameAt(beat);
      placeText(chordName, 10, LANE_Y + 6, seg.name, { scale: 2, color: 'foam' });
      const idx = Math.max(0, Math.min(ex.targets.length - 1, session.currentIndex < 0 ? ex.targets.length - 1 : session.currentIndex));
      const tg = ex.targets[idx];
      if (isBass) drawBassTab(hud, inst.id, 10, LANE_Y + 22, tg.kind.type === 'note' ? tg.kind.pos ?? null : null, 'lime');
      else drawMiniChord(hud, seg.name, 12, LANE_Y + 30, 4, 4);
      const label = STAGES[stg].label;
      // Venue label.
      hud.fillStyle(paletteInt('abyss'), 0.8).fillRect(W - 8 - measureText(label) - 4, 98, measureText(label) + 8, 11);
      placeText(stageText, W - 8, 100, label, { color: col, align: 'right' });
      const bannerOn = t < bannerUntil && banner !== '';
      if (bannerOn) {
        placeText(bannerBig, W / 2, 101, banner, { scale: measureText(banner) * 2 <= 200 ? 2 : 1, color: bannerColor, align: 'center' });
        placeText(bannerSmall, W / 2, 118, bannerSub, { color: 'foam', align: 'center' });
        hud.fillStyle(paletteInt('abyss'), 0.6).fillRect(W / 2 - 110, 97, 220, 31);
      } else {
        placeText(bannerBig, W / 2, 101, '', { scale: 2 });
        placeText(bannerSmall, W / 2, 118, '', {});
      }
      if (pop && t - pop.born < 800) {
        placeText(popText, HIT_X, LANE_Y + 57 + 0 * (t - pop.born), pop.text, { color: pop.color, align: 'center' });
        popText.setAlpha(t - pop.born < 500 ? 1 : 1 - (t - pop.born - 500) / 300);
      } else popText.setAlpha(0);
      if (t > ((msgText.getData('until') as number | undefined) ?? 0)) placeText(msgText, W / 2, 143, '', {});
      hooks.concierto = {
        round: run.round,
        rounds: 3,
        attempt: run.attempt,
        restarts: run.restarts,
        bpm: run.bpm,
        energy: run.energy,
        stage: run.stage,
        peakStage: STAGES[run.peakStage].id,
        score: run.score,
        combo: run.combo,
        bestCombo: run.bestCombo,
        multiplier: run.multiplier,
        lights: run.lights,
        lit: t - lightsAt < 1500,
        chord: seg.name,
        next: segs()[lane.segmentAt(beat + 0.25) + 1]?.name ?? '',
        strokes: lane.strokes.map((s) => {
          const k = ex.targets[s.index].kind;
          return { index: s.index, beat: s.beat, dir: s.dir, kind: k.type, first: s.first, chord: segs()[lane.segmentAt(s.beat)].name, midi: k.type === 'note' ? k.midi : null };
        }),
        kick: isBass,
        banner: bannerOn ? banner : '',
        over: ended,
      };
    };
    this.events.on(Phaser.Scenes.Events.UPDATE, redraw);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.events.off(Phaser.Scenes.Events.UPDATE, redraw);
      offs.forEach((f) => f());
      backing?.stop();
      lane.destroy();
      session.dispose();
      hooks.concierto = null;
    });

    // Song 1 runs on the launcher's session.
    hooks.judged = [];
    wire(session);
    beginGame(this, data, { manual: true });
    playKick();
    say('CANCIÓN 1', `TEMPO ${run.bpm} BPM`, 'cyan', 2400);
    showHud();
  }
}
