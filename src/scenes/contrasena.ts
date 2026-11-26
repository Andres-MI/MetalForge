import Phaser from 'phaser';
import { measureText } from '../art/font';
import { drawText, placeText } from '../art/text';
import { addBackground, enterScene, H, profileStore, W } from '../engine/kit';
import { hooks } from '../engine/hooks';
import { earBpm, earNotes, earPhrases, generateEar } from '../exercises';
import { MAX_HEARTS, ContrasenaRun, DOORS_PER_FLOOR, FLOORS, MAX_WRONG, type DoorPlan } from '../game/contrasena/state';
import { playPhrase, type PhraseSound } from '../game/ear/phrase';
import { makeFakeControl } from '../game/fakePlayer';
import { FakeInput } from '../game/input';
import { saveArcadeBest } from '../game/progressBlob';
import { GAMES } from '../game/registry';
import { beginGame, showResults, trackEnergy } from '../game/scene';
import type { GameSession } from '../game/session';
import type { GameSceneData } from '../game/types';
import type { Exercise } from '../model/exercise';
import { noteName } from '../model/instrument';
import { summarize } from '../scoring/summary';
import type { ScoredTarget } from '../scoring/types';
import { paletteInt, type PaletteKey } from '../ui/palette';

const SEED_STEP = 7919;
/** Seconds of "PISO n" / door title before the guardian speaks. */
const INTRO = 1.2;
/** Seconds the opened or jammed door stays before the next one. */
const OUTRO = 1.3;
const DOOR_X = 80;
const GUARD_X = 240;

type Phase = 'listen' | 'turn' | 'open' | 'locked' | 'floor';

/**
 * Contraseña: the ARCADE practice game for the ear. A dungeon of doors: every guardian beeps a melody (a phrase of the
 * level's scale) and the player repeats it to open the door. Hearts, combo and pace live in src/game/contrasena/; here only
 * drawing and glue. The guardian is silent for the Judge: while it beeps the session ignores the microphone (ListenGate).
 * One replay per door (H) costs the clean bonus. Wrong notes loosen the lock; three jam the door. Time runs only while the
 * player answers. Losing every heart repeats the floor slower and shorter ("Otra vez, más despacio").
 */
export class ContrasenaScene extends Phaser.Scene {
  constructor() {
    super('contrasena');
  }

  create(data0: GameSceneData): void {
    enterScene(this, 'contrasena');
    addBackground(this);
    const store = profileStore(this);
    const def = GAMES[data0.params.gameId];
    const baseSeed = data0.params.seed ?? 1;
    const instId = data0.exercise.instrument;
    const level = data0.level;
    const run = new ContrasenaRun(earNotes(level, instId), instId);
    const levelBpm = earBpm(level, instId);

    const exerciseFor = (plan: DoorPlan): Exercise => {
      const ex = generateEar({ instrument: instId, level, seed: baseSeed + (plan.attempt - 1) * SEED_STEP, notes: plan.notes, phrases: 1 });
      return { ...ex, bpm: Math.max(30, Math.round(levelBpm * plan.tempoScale)) };
    };
    // The launcher's session has the generator's phrase: start over with the one of the first door (and mute the click).
    let session: GameSession = data0.session.spawn(exerciseFor(run.plan()), { metronome: { on: false } });
    data0.session.release();
    const data: GameSceneData = { ...data0, session };

    let plan: DoorPlan = run.plan();
    let phase: Phase = 'floor';
    let notes = earPhrases(session.exercise)[0].notes;
    let beadState: ('pending' | 'done' | 'skipped')[] = [];
    let offs: (() => void)[] = [];
    let playing: { startedAt: number; sound: PhraseSound } | null = null;
    let pendingPlay: number | null = null; // input time at which the guardian starts to speak
    let pendingStep: { at: number; what: 'next' | 'fail' } | null = null;
    let deadline = Infinity;
    /** Seconds of answering time the door still has; it runs only while the guardian is silent. */
    let budget = 0;
    let jamNext: 'time' | 'wrongs' | null = null;
    let jamReason: 'time' | 'wrongs' = 'time';
    let wrongs = 0;
    let replays = 0;
    let wrongMidi = -1;
    let hits = 0;
    let timeLeft = 0;
    let banner = '';
    let bannerSub = '';
    let bannerColor: PaletteKey = 'cyan';
    let message = '';
    let messageColor: PaletteKey = 'dim';
    let messageAt = -1e9;
    let outcomeAt = -1e9;
    let outcomeKind: 'clean' | 'assisted' | 'fumbled' | 'locked' | null = null;
    let strays = 0;
    let ended = false;
    let jammed = false;
    const completed: ScoredTarget[] = [];

    // ---- static layout ----
    drawText(this, 8, 6, 'CONTRASEÑA', { scale: 2, color: def.accent, depth: 10 });
    const scoreText = drawText(this, W - 8, 6, '0', { scale: 2, color: 'foam', align: 'right', depth: 10 });
    const levelText = drawText(this, W - 8, 24, '', { color: 'foam', align: 'right', depth: 10 });
    const floorText = drawText(this, W - 8, 34, '', { color: 'dim', align: 'right', depth: 10 });
    const comboText = drawText(this, W - 8, 44, '', { color: 'dim', align: 'right', depth: 10 });
    const hearts = Array.from({ length: MAX_HEARTS }, (_, i) => this.add.image(8 + i * 10, 24, 'heart').setOrigin(0, 0).setDepth(10));
    const back = this.add.graphics().setDepth(1);
    const g = this.add.graphics().setDepth(8);
    const door = this.add.image(DOOR_X, 120, 'door-closed').setOrigin(0.5, 1).setDepth(3).setScale(2);
    const guardian = this.add.sprite(GUARD_X, 118, 'guardian', 'f0').setOrigin(0.5, 1).setDepth(4).setScale(3);
    const status = drawText(this, W / 2, 68, '', { scale: 2, color: 'cyan', align: 'center', depth: 11 });
    const info = drawText(this, W / 2, 151, '', { color: 'foam', align: 'center', depth: 10 });
    const keys = drawText(this, W / 2, H - 8, '', { color: 'dim', align: 'center', depth: 10 });
    const bannerBox = this.add.graphics().setDepth(11);
    const bannerText = drawText(this, W / 2, 46, '', { scale: 2, color: 'amber', align: 'center', depth: 12 });
    const bannerSubText = drawText(this, W / 2, 64, '', { color: 'foam', align: 'center', depth: 12 });

    const now = () => session.input.now();
    const showKeys = () => placeText(keys, W / 2, H - 8, replays < 1 ? 'H oír otra vez (una por puerta)   Esc salir' : 'Esc salir', { color: 'dim', align: 'center' });
    const showHud = () => {
      placeText(scoreText, W - 8, 6, String(run.score), { scale: 2, color: 'foam', align: 'right' });
      placeText(levelText, W - 8, 24, `NIVEL ${level}  ·  ${plan.notes} NOTAS`, { color: 'foam', align: 'right' });
      placeText(floorText, W - 8, 34, `PISO ${plan.floor}/${FLOORS}  PUERTA ${plan.door}/${DOORS_PER_FLOOR}`, { color: 'dim', align: 'right' });
      const m = run.multiplier;
      placeText(comboText, W - 8, 44, `RACHA ${run.combo}  ·  x${m}`, { color: m >= 4 ? 'lime' : m >= 2 ? 'cyan' : 'dim', align: 'right' });
      hearts.forEach((h, i) => h.setTexture(i < run.hearts ? 'heart' : 'heart-empty'));
    };
    const say = (text: string, color: PaletteKey) => {
      message = text;
      messageColor = color;
      messageAt = this.time.now;
    };

    // ---- doors ----
    const wire = (s: GameSession, first: boolean) => {
      notes = earPhrases(s.exercise)[0].notes;
      beadState = notes.map(() => 'pending');
      offs.forEach((f) => f());
      offs = [
        s.on('stray', () => strays++),
        s.on('wrongAttempt', (r) => onWrong(s, r)),
        s.on('targetResolved', (r) => onResolved(s, r)),
        s.on('finished', (_summary, results) => onFinished(s, results)),
      ];
      if (!first) offs.push(trackEnergy(this, s));
      hooks.fake = s.input instanceof FakeInput ? makeFakeControl(s, s.input) : null;
      s.metronome.setMuted(true);
      wrongs = 0;
      replays = 0;
      hits = 0;
      wrongMidi = -1;
      jammed = false;
      jamNext = null;
      playing = null;
      deadline = Infinity;
      budget = plan.limit;
      outcomeKind = null;
      phase = 'listen';
      pendingPlay = s.input.now() + INTRO;
      door.setTexture('door-closed');
      showHud();
      showKeys();
    };

    const speak = () => {
      banner = bannerSub = '';
      const sound = playPhrase(session, notes.map((n) => ({ midi: n.midi, beats: n.beats })), session.exercise.bpm ?? 60, session.input.context);
      playing = { startedAt: now(), sound };
      phase = 'listen';
    };

    const onWrong = (s: GameSession, r: ScoredTarget) => {
      if (s !== session || ended || phase !== 'turn') return;
      wrongs++;
      wrongMidi = r.heard?.[0] ?? -1;
      say(wrongMidi >= 0 ? `Esa no es: ${noteName(wrongMidi)}` : 'Esa no es', 'violet');
      this.cameras.main.flash(70, 154, 92, 255, false);
      if (wrongs >= MAX_WRONG) jamNext = 'wrongs';
    };

    /** The door jams: the notes left are given up so the door's session ends with them as misses (they weigh in the review). */
    const jam = (reason: 'time' | 'wrongs') => {
      if (jammed) return;
      jammed = true;
      jamReason = reason;
      phase = 'locked';
      timeLeft = 0;
      while (session.currentIndex < notes.length && !session.finished) session.skipCurrent();
    };

    const onResolved = (s: GameSession, r: ScoredTarget) => {
      if (s !== session || ended) return;
      const i = r.index;
      beadState[i] = r.judgement === 'hit' ? 'done' : 'skipped';
      hooks.judged.push({ index: i, judgement: r.judgement, deltaMs: Math.round(r.delta * 1000) });
      if (r.judgement === 'hit') {
        hits++;
        say('', 'dim');
      }
    };

    const onFinished = (s: GameSession, results: ScoredTarget[]) => {
      if (s !== session || ended) return;
      completed.push(...results);
      const wrongTotal = results.reduce((n, r) => n + r.wrongAttempts, 0);
      const opened = results.every((r) => r.judgement === 'hit');
      if (opened) timeLeft = Math.max(0, Math.min(1, (deadline - now()) / plan.limit));
      const res = run.resolve({ hits: results.filter((r) => r.judgement === 'hit').length, total: results.length, wrongs: wrongTotal, replays, timeLeft });
      outcomeKind = res.outcome;
      outcomeAt = this.time.now;
      phase = opened ? 'open' : 'locked';
      door.setTexture(opened ? 'door-open' : 'door-closed');
      if (opened) {
        say(res.outcome === 'clean' ? `ABIERTA  +${res.points}` : res.outcome === 'assisted' ? `ABIERTA CON AYUDA  +${res.points}` : `ABIERTA, CON TROPIEZOS  +${res.points}`, res.outcome === 'clean' ? 'lime' : 'amber');
      } else {
        say(jamReason === 'wrongs' ? 'LA PUERTA SE ATASCA' : 'SE ACABÓ EL TIEMPO', 'magenta');
        this.cameras.main.flash(90, 255, 63, 180, false);
      }
      showHud();
      pendingStep = { at: now() + OUTRO, what: res.floorFailed ? 'fail' : 'next' };
    };

    const finishRun = (title: string, color: PaletteKey) => {
      if (ended) return;
      ended = true;
      banner = title;
      bannerColor = color;
      bannerSub = '';
      phase = 'floor';
      const pool = completed;
      const summary = summarize(pool, Math.max(1, pool.length), false, strays);
      const open = (previousBest: number, newBest: boolean) => {
        if (!this.scene.isActive()) return;
        showResults(this, { params: data.params, mode: data.mode, level, skill: data.skill, summary, arcade: { score: run.score, bestCombo: run.bestCombo, previousBest, newBest } });
      };
      saveArcadeBest(store, instId, def.id, level, { score: run.score, bestCombo: run.bestCombo }).then(
        (b) => open(b.previousBest, b.newBest),
        () => open(0, false),
      );
    };

    const switchDoor = (title: string, sub: string, color: PaletteKey) => {
      plan = run.plan();
      session.release();
      if (session.input instanceof FakeInput) session.input.clearPending();
      session = session.spawn(exerciseFor(plan), { countInBeats: 0, metronome: { on: false } });
      banner = title;
      bannerSub = sub;
      bannerColor = color;
      wire(session, false);
      session.start();
      message = '';
    };

    const step = () => {
      if (ended || !pendingStep || now() < pendingStep.at) return;
      const what = pendingStep.what;
      pendingStep = null;
      if (what === 'fail') {
        const fail = run.failFloor();
        showHud();
        if (fail.over) {
          session.release();
          finishRun('FIN DE LA PARTIDA', 'amber');
          return;
        }
        switchDoor('Otra vez, más despacio', `PISO ${run.floor}  ·  ${run.plan().notes} NOTAS  ·  ${run.plan().secondsPerNote.toFixed(1)} S POR NOTA`, 'amber');
        return;
      }
      const end = run.completeDoor();
      showHud();
      if (end.over) {
        session.release();
        finishRun('¡MAZMORRA SUPERADA!', 'lime');
        return;
      }
      if (end.floorDone) {
        switchDoor(`PISO ${run.floor}`, end.floorBonus ? `PISO PERFECTO  +${end.floorBonus}` : end.heartGained ? 'Recuperas un corazón' : '', 'cyan');
      } else switchDoor(`PUERTA ${run.door}`, `${run.plan().notes} NOTAS`, 'cyan');
    };

    // ---- input ----
    const kb = this.input.keyboard;
    kb?.on('keydown-H', () => {
      if (ended || phase !== 'turn' || replays >= 1) return;
      replays++;
      budget = Math.max(1, deadline - now());
      deadline = Infinity;
      showKeys();
      pendingPlay = now();
    });

    // ---- drawing and flow ----
    const beadX = (i: number, n: number) => Math.round(W / 2 + (i - (n - 1) / 2) * Math.min(24, (W - 40) / n));
    const redraw = () => {
      const t = this.time.now;
      const clock = now();
      step();
      if (!ended && session.clock.state === 'running' && !session.finished) {
        if (pendingPlay !== null && clock >= pendingPlay && (phase === 'listen' || phase === 'turn')) {
          pendingPlay = null;
          speak();
        }
        if (playing && clock >= playing.sound.opensAt) {
          // The guardian is silent: the player's time starts (after a replay it goes on with what was left).
          playing = null;
          phase = 'turn';
          deadline = clock + budget;
        }
        if (phase === 'turn' && (jamNext || clock >= deadline)) jam(jamNext ?? 'time');
      }

      // ---- scenery ----
      back.clear();
      g.clear();
      back.fillStyle(paletteInt('abyss'), 0.55).fillRect(0, 54, W, 74);
      for (let row = 0; row < 5; row++) for (let x = (row % 2) * 8 - 8; x < W; x += 16) back.fillStyle(paletteInt('water'), 0.35).fillRect(x + 1, 56 + row * 14, 14, 12);
      back.fillStyle(paletteInt('dim'), 0.8).fillRect(0, 128, W, 1);
      back.fillStyle(paletteInt('deep'), 0.8).fillRect(0, 129, W, 8);
      // Torches on both sides.
      for (const tx of [26, 296]) {
        const fl = 0.7 + 0.3 * Math.sin(t / 90 + tx);
        back.fillStyle(paletteInt('dim'), 1).fillRect(tx - 1, 96, 3, 12);
        back.fillStyle(paletteInt('amber'), 0.5 * fl).fillCircle(tx, 92, 6);
        back.fillStyle(paletteInt('amber'), 1).fillRect(tx - 1, 88, 3, 5).fillStyle(paletteInt('foam'), 1).fillRect(tx, 90, 1, 2);
      }
      // Guardian: shut mouth while it listens, open mouth (and a little shake) while it beeps.
      const talking = phase === 'listen' && playing !== null;
      guardian.setFrame(talking && Math.floor(t / 130) % 2 === 0 ? 'f1' : 'f0');
      guardian.setY(118 + (talking ? Math.round(Math.sin(t / 60)) : 0));
      guardian.setTint(paletteInt(phase === 'locked' ? 'magenta' : 'foam'));
      if (talking) {
        for (let k = 0; k < 3; k++) {
          const age = (t / 500 + k / 3) % 1;
          g.lineStyle(1, paletteInt('amber'), (1 - age) * 0.7).strokeCircle(GUARD_X - 20, 90, 6 + age * 22);
        }
      }
      door.setAlpha(1);

      // ---- beads: the lock, one note each ----
      const total = notes.length;
      const elapsed = playing ? clock - playing.startedAt : -1;
      let lit = -1;
      if (playing && elapsed >= 0 && elapsed <= playing.sound.sound - 0.35) playing.sound.starts.forEach((s0, i) => (elapsed >= s0 ? (lit = i) : 0));
      const cur = session.currentIndex;
      notes.forEach((_n, i) => {
        const x = beadX(i, total);
        const y = 142;
        const st = beadState[i];
        const current = phase === 'turn' && i === cur;
        const col: PaletteKey = st === 'done' ? 'lime' : st === 'skipped' ? 'magenta' : lit === i ? 'amber' : current ? 'foam' : 'dim';
        if (st === 'done' || lit === i) g.fillStyle(paletteInt(col), 0.9).fillCircle(x, y, 5);
        else if (st === 'skipped') g.fillStyle(paletteInt('magenta'), 0.35).fillCircle(x, y, 5);
        g.lineStyle(1, paletteInt(col), current ? 0.6 + 0.4 * Math.sin(t / 120) : 1).strokeCircle(x + 0.5, y + 0.5, 5.5);
      });
      // Wrong notes: three pips under the door.
      for (let k = 0; k < MAX_WRONG; k++) {
        const x = DOOR_X - 8 + k * 8;
        g.fillStyle(paletteInt(k < wrongs ? 'violet' : 'dim'), k < wrongs ? 1 : 0.45).fillRect(x, 123, 5, 3);
      }

      // ---- timer bar: only while the player answers ----
      const bar = { x: 40, y: 164, w: W - 80, h: 3 };
      if (phase === 'turn' && Number.isFinite(deadline)) {
        const frac = Math.max(0, Math.min(1, (deadline - clock) / plan.limit));
        g.fillStyle(paletteInt('deep'), 1).fillRect(bar.x, bar.y, bar.w, bar.h);
        const urgent = frac < 0.25 && Math.floor(t / 110) % 2 === 0;
        g.fillStyle(paletteInt(urgent ? 'magenta' : frac < 0.5 ? 'amber' : 'cyan'), 1).fillRect(bar.x, bar.y, Math.round(bar.w * frac), bar.h);
      }

      const statusText = ended ? 'FIN' : phase === 'listen' ? 'ESCUCHA' : phase === 'turn' ? 'REPITE' : phase === 'open' ? 'ABIERTA' : phase === 'locked' ? 'ATASCADA' : '';
      placeText(status, W / 2, 68, banner ? '' : statusText, { scale: 2, color: phase === 'turn' ? 'lime' : phase === 'locked' ? 'magenta' : phase === 'open' ? 'lime' : 'cyan', align: 'center' });
      placeText(info, W / 2, 151, message, { color: messageColor, align: 'center' });
      const age = t - messageAt;
      info.setAlpha(message ? (age < 1800 || phase === 'open' || phase === 'locked' ? 1 : 0.6) : 0);
      void outcomeKind;
      void outcomeAt;

      // Banner between doors.
      bannerBox.clear();
      if (banner && (phase === 'listen' && playing === null)) {
        const bw = Math.min(W - 8, Math.max(measureText(banner) * 2, measureText(bannerSub)) + 20);
        bannerBox.fillStyle(paletteInt('abyss'), 0.96).fillRect(Math.round(W / 2 - bw / 2), 38, bw, bannerSub ? 40 : 28);
        bannerBox.lineStyle(1, paletteInt(bannerColor), 1).strokeRect(Math.round(W / 2 - bw / 2) + 0.5, 38.5, bw - 1, bannerSub ? 39 : 27);
        placeText(bannerText, W / 2, 46, banner, { scale: 2, color: bannerColor, align: 'center' });
        placeText(bannerSubText, W / 2, 64, bannerSub, { color: 'foam', align: 'center' });
      } else {
        placeText(bannerText, W / 2, 46, '', {});
        placeText(bannerSubText, W / 2, 64, '', {});
      }
      if (ended && banner) {
        const ew = Math.min(W - 8, measureText(banner) * 2 + 20);
        bannerBox.fillStyle(paletteInt('abyss'), 0.96).fillRect(Math.round(W / 2 - ew / 2), 38, ew, 28);
        placeText(bannerText, W / 2, 46, banner, { scale: 2, color: bannerColor, align: 'center' });
      }

      hooks.contrasena = {
        phase,
        floor: plan.floor,
        floors: FLOORS,
        door: plan.door,
        doors: DOORS_PER_FLOOR,
        doorNo: plan.doorNo,
        boss: plan.boss,
        attempt: run.attempt,
        restarts: run.restarts,
        hearts: run.hearts,
        score: run.score,
        combo: run.combo,
        bestCombo: run.bestCombo,
        multiplier: run.multiplier,
        midis: notes.map((n) => n.midi),
        note: Math.min(cur, total),
        notes: plan.notes,
        secondsPerNote: plan.secondsPerNote,
        tempoScale: plan.tempoScale,
        limit: plan.limit,
        remaining: phase === 'turn' && Number.isFinite(deadline) ? Math.max(0, deadline - clock) : null,
        listenUntil: session.gate.until,
        now: clock,
        ignored: session.gate.dropped,
        wrongs,
        replaysLeft: Math.max(0, 1 - replays),
        banner: banner && phase === 'listen' && playing === null ? banner : '',
        over: ended || run.over,
      };
    };

    wire(session, true);
    plan = run.plan();
    banner = `PISO ${plan.floor}`;
    bannerSub = 'Escucha al guardián y repite su melodía';
    bannerColor = 'cyan';
    showHud();
    this.events.on(Phaser.Scenes.Events.UPDATE, redraw);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.events.off(Phaser.Scenes.Events.UPDATE, redraw);
      offs.forEach((f) => f());
      playing?.sound.stop();
      session.dispose();
      hooks.contrasena = null;
    });

    beginGame(this, data, { manual: true });
  }
}
