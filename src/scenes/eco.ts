import Phaser from 'phaser';
import { drawText, placeText } from '../art/text';
import { addBackground, enterScene, H, W } from '../engine/kit';
import { hooks } from '../engine/hooks';
import { earHint, earPhrases, earZone, levelLabel } from '../exercises';
import { playPhrase, type PhraseSound } from '../game/ear/phrase';
import { directionHint } from '../game/frets/board';
import { GAMES } from '../game/registry';
import { beginGame } from '../game/scene';
import type { GameSceneData } from '../game/types';
import { INSTRUMENTS, noteName } from '../model/instrument';
import { paletteInt, type PaletteKey } from '../ui/palette';
import { drawHintBoard } from './earDraw';

type Phase = 'listen' | 'repeat' | 'done';
type Bead = 'pending' | 'done' | 'wrong' | 'skipped';

/** Seconds between hearing that a note was wrong and the game playing the phrase again from it (the player may fix it first). */
const REPLAY_DELAY = 0.7;
/** Seconds of silence between a repeated phrase and the next one. */
const NEXT_DELAY = 0.9;
const START_DELAY = 0.6;

/**
 * Eco: the sober LEARN game for the ear. The echo jellyfish plays a short phrase (synthesised, in the scale of the level)
 * and the player repeats it. No clock and no penalty: a wrong note is marked ("tocaste Mi, más agudo") and the phrase plays
 * again from that note. H hears the whole phrase again, S skips the note. While the game sounds the session does not judge
 * (ListenGate): the microphone must not hear the speakers. The hint (first note, zone of the board) fades with the level.
 */
export class EcoScene extends Phaser.Scene {
  constructor() {
    super('eco');
  }

  create(data: GameSceneData): void {
    enterScene(this, 'eco');
    addBackground(this);
    const { session, exercise } = data;
    const def = GAMES[data.params.gameId];
    const inst = INSTRUMENTS[exercise.instrument];
    const phrases = earPhrases(exercise);
    const hint = earHint(data.level);
    const zone = earZone(exercise.instrument, data.level);
    const idxOf = new Map(zone.map((z) => [z.midi, z.idx]));
    const bpm = exercise.bpm ?? 60;
    session.metronome.setMuted(true);

    let p = 0;
    let phase: Phase = 'listen';
    let beads: Bead[] = phrases[0].notes.map(() => 'pending');
    let playing: { from: number; startedAt: number; sound: PhraseSound } | null = null;
    let pendingPlay: { at: number; from: number } | null = { at: session.input.now() + START_DELAY, from: 0 };
    let replays = 0;
    let playsOfPhrase = 0;
    let wrongMidi = -1;
    let wrongNote = -1;
    let message = '';
    let messageColor: PaletteKey = 'dim';
    let flashAt = -1e9;
    let over = false;
    let doneCount = 0;

    const phrase = () => phrases[Math.min(p, phrases.length - 1)];
    const first = () => phrase().notes[0];
    const now = () => session.input.now();

    // ---- static layout ----
    drawText(this, 8, 8, 'ECO', { scale: 2, color: def.accent, depth: 10 });
    drawText(this, W - 8, 8, `NIVEL ${data.level}`, { color: 'foam', align: 'right', depth: 10 });
    drawText(this, W - 8, 17, levelLabel('ear', data.level, exercise.instrument), { color: 'dim', align: 'right', depth: 10 });
    const progress = drawText(this, 8, 26, '', { color: 'dim', depth: 10 });
    const status = drawText(this, W / 2, 66, '', { scale: 2, color: 'cyan', align: 'center', depth: 10 });
    const info = drawText(this, W / 2, 116, '', { color: 'foam', align: 'center', depth: 10 });
    const start = drawText(this, W / 2, 126, '', { color: 'amber', align: 'center', depth: 10 });
    drawText(this, W / 2, H - 9, 'H oír otra vez   S saltar nota   Esc salir', { color: 'dim', align: 'center', depth: 10 });
    const orb = this.add.sprite(W / 2, 42, 'echo-orb').setScale(2).setDepth(6);
    orb.play('echo-orb');
    const back = this.add.graphics().setDepth(3);
    const g = this.add.graphics().setDepth(7);
    const names = Array.from({ length: 10 }, () => drawText(this, 0, 0, '', { color: 'foam', align: 'center', depth: 9 }));
    const board = hint === 'none' ? null : drawHintBoard(this, inst.id, zone.map((z) => z.pos), 136);

    const showProgress = () => placeText(progress, 8, 26, `FRASE ${Math.min(p + 1, phrases.length)} / ${phrases.length}   notas ${doneCount}`, { color: 'dim' });
    showProgress();

    const showHint = () => {
      if (!board) return;
      const f = first();
      const names0 = noteName(f.midi);
      board.show(hint === 'zone' ? zone.map((z) => z.pos) : [], f.pos ?? null);
      placeText(start, W / 2, 126, `Empieza en ${names0}`, { color: 'amber', align: 'center' });
    };
    showHint();

    // ---- playback ----
    const play = (from: number) => {
      const notes = phrase().notes.slice(from).map((n) => ({ midi: n.midi, beats: n.beats }));
      playing?.sound.stop();
      const sound = playPhrase(session, notes, bpm, session.input.context);
      playing = { from, startedAt: now(), sound };
      phase = 'listen';
      if (playsOfPhrase++ > 0) replays++;
    };

    // ---- input ----
    const kb = this.input.keyboard;
    kb?.on('keydown-H', () => {
      if (over || phase !== 'repeat') return;
      pendingPlay = { at: now(), from: 0 };
    });
    kb?.on('keydown-S', () => {
      if (!over && phase === 'repeat') session.skipCurrent();
    });

    // ---- events ----
    session.on('wrongAttempt', (r) => {
      if (over) return;
      const note = r.index - phrase().notes[0].index;
      const heard = r.heard?.[0];
      beads[note] = 'wrong';
      wrongNote = note;
      wrongMidi = heard ?? -1;
      const target = phrase().notes[note];
      message = heard === undefined ? 'Esa no es' : `Tocaste ${noteName(heard)}: ${directionHint(heard, target.midi).text}`;
      messageColor = 'violet';
      pendingPlay = { at: now() + REPLAY_DELAY, from: note };
      flashAt = this.time.now;
    });
    session.on('targetResolved', (r) => {
      const note = r.index - phrase().notes[0].index;
      beads[note] = r.judgement === 'hit' ? 'done' : 'skipped';
      if (r.judgement === 'hit') doneCount++;
      if (wrongNote === note) {
        wrongNote = -1;
        wrongMidi = -1;
      }
      // The note was fixed before the game replayed the phrase: no need to.
      if (pendingPlay && pendingPlay.from <= note && phase === 'repeat') pendingPlay = null;
      message = r.judgement === 'hit' ? '' : 'Siguiente';
      messageColor = 'dim';
      flashAt = this.time.now;
      showProgress();
      if (note < phrase().notes.length - 1) return;
      // Last note of the phrase.
      if (p + 1 >= phrases.length) {
        phase = 'done';
        over = true;
        message = '¡Eco completo!';
        messageColor = 'lime';
        return;
      }
      p++;
      playsOfPhrase = 0;
      beads = phrase().notes.map(() => 'pending');
      wrongNote = -1;
      wrongMidi = -1;
      // A pause between phrases in which the microphone is deaf: the ring of the last note must not count as the first of the next.
      session.gate.deafen(now(), NEXT_DELAY);
      pendingPlay = { at: now() + NEXT_DELAY, from: 0 };
      phase = 'listen';
      showProgress();
      showHint();
    });

    // ---- drawing and flow ----
    const beadX = (i: number, n: number) => Math.round(W / 2 + (i - (n - 1) / 2) * Math.min(28, (W - 48) / n));
    const redraw = () => {
      const t = this.time.now;
      const clock = now();
      if (!over && session.clock.state === 'running') {
        if (pendingPlay && clock >= pendingPlay.at) {
          const { from } = pendingPlay;
          pendingPlay = null;
          play(from);
          if (from > 0) beads = beads.map((b, i) => (i >= from && b === 'wrong' ? 'pending' : b));
          wrongNote = -1;
          wrongMidi = -1;
          messageColor = 'cyan';
          message = from > 0 ? 'Otra vez, desde esa nota' : '';
        }
        if (playing && clock >= playing.sound.opensAt) {
          playing = null;
          phase = 'repeat';
          message = '';
        }
      }
      back.clear();
      g.clear();
      // Rings that spread from the jellyfish while the game plays and while the player has the word.
      const listening = phase === 'listen';
      const pulse = 0.5 + 0.5 * Math.sin(t / (listening ? 120 : 380));
      orb.setScale(2 + (listening ? 0.15 * pulse : 0)).setTint(paletteInt(listening ? 'cyan' : phase === 'done' ? 'lime' : 'foam'));
      orb.y = 42 + Math.round(Math.sin(t / 500) * 2);
      const ringColor: PaletteKey = listening ? 'cyan' : 'lime';
      for (let k = 0; k < 3; k++) {
        const age = ((t / (listening ? 700 : 2000)) + k / 3) % 1;
        const rad = 14 + age * 40;
        back.lineStyle(1, paletteInt(ringColor), (1 - age) * (listening ? 0.55 : phase === 'done' ? 0.2 : 0.18)).strokeCircle(W / 2, 42, rad);
      }
      placeText(status, W / 2, 66, phase === 'listen' ? 'ESCUCHA' : phase === 'repeat' ? 'TU TURNO' : '¡ECO!', { scale: 2, color: phase === 'listen' ? 'cyan' : 'lime', align: 'center' });

      // Beads: one per note; they light while the phrase sounds and show the note once it is repeated.
      const notes = phrase().notes;
      const elapsed = playing ? clock - playing.startedAt : -1;
      const lit = playing ? lastStartAtMost(playing.sound.starts, elapsed, playing.sound.sound - 0.35) + playing.from : -1;
      notes.forEach((n, i) => {
        const x = beadX(i, notes.length);
        const idx = idxOf.get(n.midi) ?? 0;
        const state = beads[i];
        const current = phase === 'repeat' && i === session.currentIndex - notes[0].index;
        const y = 92 - (state === 'done' ? Math.round(idx * 1.4) : 0);
        const col: PaletteKey = state === 'done' ? 'lime' : state === 'wrong' ? 'violet' : state === 'skipped' ? 'dim' : lit === i ? 'cyan' : current ? 'foam' : 'dim';
        if (state === 'done' || lit === i) g.fillStyle(paletteInt(col), state === 'done' ? 0.9 : 0.8).fillCircle(x, y, 6);
        else if (state === 'wrong') g.fillStyle(paletteInt('violet'), 0.35).fillCircle(x, y, 6);
        g.lineStyle(1, paletteInt(col), current ? 0.6 + 0.4 * pulse : 1).strokeCircle(x + 0.5, y + 0.5, 6.5);
        if (state === 'wrong') {
          g.lineStyle(1, paletteInt('violet'), 1).lineBetween(x - 3, y - 3, x + 3, y + 3).lineBetween(x - 3, y + 3, x + 3, y - 3);
        }
        placeText(names[i], x, y + 10, state === 'done' ? noteName(n.midi) : '', { color: 'foam', align: 'center' });
      });
      names.slice(notes.length).forEach((nm) => placeText(nm, 0, 0, '', {}));

      placeText(info, W / 2, 116, message, { color: messageColor, align: 'center' });
      if (!board) placeText(start, W / 2, 126, '', {});
      const age = t - flashAt;
      if (age < 250) back.fillStyle(paletteInt(messageColor === 'violet' ? 'violet' : 'lime'), 0.12 * (1 - age / 250)).fillRect(0, 82, W, 22);

      hooks.eco = {
        phase,
        phrase: p,
        phrases: phrases.length,
        midis: notes.map((n) => n.midi),
        note: phase === 'done' ? -1 : session.currentIndex - notes[0].index,
        done: doneCount,
        listenUntil: session.gate.until,
        now: clock,
        ignored: session.gate.dropped,
        wrongMidi,
        wrongNote,
        replayFrom: pendingPlay ? pendingPlay.from : -1,
        replays,
        hint,
        hintBoard: !!board,
        over,
      };
    };
    this.events.on(Phaser.Scenes.Events.UPDATE, redraw);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.events.off(Phaser.Scenes.Events.UPDATE, redraw);
      playing?.sound.stop();
      board?.destroy();
      hooks.eco = null;
    });

    beginGame(this, data);
  }
}

/** Index of the last start that is `<= t` (the note sounding now), or -1 when none or the sound is over. */
function lastStartAtMost(starts: number[], t: number, end: number): number {
  if (t < 0 || t > end) return -1;
  let k = -1;
  starts.forEach((s, i) => {
    if (t >= s) k = i;
  });
  return k;
}
