import Phaser from 'phaser';
import { measureText, wrapText } from '../art/font';
import { drawText, placeText } from '../art/text';
import { hooks } from '../engine/hooks';
import { addBackground, enterScene, H, W } from '../engine/kit';
import { levelLabel } from '../exercises';
import { chordFeedback } from '../game/chords/feedback';
import { hearChord } from '../game/chords/hear';
import { chordLabel, chordToneNames } from '../game/chords/names';
import { GAMES } from '../game/registry';
import { beginGame } from '../game/scene';
import { echoKick, KICK_VOLUME, renderKickTrack } from '../game/strumming/kick';
import { kickBeats } from '../game/strumming/pattern';
import { playBuffer } from '../game/scales/backing';
import type { GameSceneData } from '../game/types';
import { JUDGEMENT_STYLE, panel } from '../game/ui';
import { INSTRUMENTS, noteName } from '../model/instrument';
import type { ScoredTarget } from '../scoring/types';
import type { PaletteKey } from '../ui/palette';
import { drawChordBox, type ChordBoxArt } from './chordsDraw';
import { drawBassTab, StrokeLane } from './strummingDraw';

const PANEL_Y = 94;
const LANE_Y = 34;
const HIT_X = 70;
const PX_BEAT = 36;

/**
 * Compás: the sober LEARN game of strumming. The pattern scrolls over the beat as guide arrows (down / up); strum on each one.
 * Only the MOMENT of each stroke is judged, plus the chord on the first stroke of each chord (guitar: the spectral check of Forja;
 * bass: the root note). The arrow's direction is a guide for the hand: audio cannot tell a down stroke from an up one, so it is
 * not scored. No clock pressure and no failing: every stroke says how it went. On a bass the exercise is a bass line locked to
 * a synthesized kick drum on beats 1 and 3 (the kick plays through the speakers: use headphones).
 */
export class CompasScene extends Phaser.Scene {
  constructor() {
    super('compas');
  }

  create(data: GameSceneData): void {
    enterScene(this, 'compas');
    addBackground(this);
    const def = GAMES[data.params.gameId];
    const ex = data.exercise;
    const session = data.session;
    const inst = INSTRUMENTS[ex.instrument];
    const isBass = inst.id !== 'guitar';
    const lane = new StrokeLane(this, ex, { y: LANE_Y, hitX: HIT_X, pxBeat: PX_BEAT, kick: isBass });
    const segs = lane.segments;
    const targetOf = (i: number) => ex.targets[i];
    const midiOf = (i: number) => {
      const k = targetOf(i).kind;
      return k.type === 'note' ? k.midi : null;
    };
    const segMidis = (si: number): number[] => {
      const seg = segs[si];
      const ms = ex.targets.slice(seg.first, seg.first + seg.count).map((t) => (t.kind.type === 'note' ? t.kind.midi : -1)).filter((m) => m >= 0);
      return [...new Set(ms)].sort((a, b) => a - b);
    };
    const guitarMidis = (si: number): number[] => {
      const k = targetOf(segs[si].first).kind;
      return k.type === 'chord' ? k.midis : [];
    };

    // ---- static layout ----
    drawText(this, 8, 6, 'COMPÁS', { scale: 2, color: def.accent, depth: 10 });
    drawText(this, W - 8, 6, `NIVEL ${data.level}`, { color: 'foam', align: 'right', depth: 10 });
    drawText(this, W - 8, 16, levelLabel('strumming', data.level, inst.id), { color: 'dim', align: 'right', depth: 10 });
    drawText(this, 8, 24, `${ex.bpm} BPM   H oír el acorde   Esc salir`, { color: 'dim', depth: 10 });
    panel(this.add.graphics().setDepth(7), 4, PANEL_Y, W - 8, 64, 'dim', 'abyss', 0.86);
    const nameBig = drawText(this, 86, PANEL_Y + 6, '', { scale: 3, color: 'foam', depth: 10 });
    const labelText = drawText(this, 86, PANEL_Y + 30, '', { color: 'cyan', depth: 10 });
    const tonesText = drawText(this, 86, PANEL_Y + 40, '', { color: 'dim', depth: 10 });
    const nextText = drawText(this, 86, PANEL_Y + 50, '', { color: 'dim', depth: 10 });
    const headText = drawText(this, 206, PANEL_Y + 6, '', { scale: 2, color: 'dim', depth: 10 });
    const lineTexts = [0, 1, 2].map((i) => drawText(this, 206, PANEL_Y + 24 + i * 9, '', { color: 'foam', depth: 10 }));
    const countersText = drawText(this, 206, PANEL_Y + 54, '', { color: 'dim', depth: 10 });
    drawText(this, W / 2, H - 19, isBass ? 'Toca el patrón encajando con el bombo (1 y 3)' : 'Rasguea en cada flecha del patrón', { color: 'foam', align: 'center', depth: 10 });
    drawText(this, W / 2, H - 10, isBass ? 'Usa AURICULARES: el bombo no debe llegar al micro' : 'La flecha solo guía la mano: puntúa el momento', { color: isBass ? 'amber' : 'dim', align: 'center', depth: 10 });
    const noteNow = drawText(this, 10, PANEL_Y + 50, '', { color: 'lime', depth: 10 });
    const g = this.add.graphics().setDepth(9);

    // ---- state ----
    let box: ChordBoxArt | null = null;
    let shownSeg = -1;
    let judged = 0;
    let hits = 0;
    let chordVerdict = 'none';
    let head = '';
    let headColor: PaletteKey = 'dim';
    let msgs: { text: string; color: PaletteKey }[] = [];
    let present: number[] = [];
    let missing: number[] = [];
    let countUntil = 0;
    let over = false;
    let backing: { stop(): void } | null = null;

    const say = (h: string, hc: PaletteKey, lines: { text: string; color: PaletteKey }[]) => {
      head = h;
      headColor = hc;
      msgs = lines.flatMap((l) => wrapText(l.text, 17).map((text) => ({ text, color: l.color }))).slice(0, 3);
    };

    const showSegment = (si: number) => {
      shownSeg = si;
      box?.destroy();
      box = null;
      present = [];
      missing = [];
      const seg = segs[si];
      placeText(nameBig, 86, PANEL_Y + 6, seg.name, { scale: 3, color: 'foam' });
      placeText(labelText, 86, PANEL_Y + 30, chordLabel(seg.name, inst.id), { color: 'cyan' });
      if (!isBass) {
        box = drawChordBox(this, seg.name, 24, PANEL_Y + 19, { sx: 8, sy: 7, labels: true, depth: 8 });
        placeText(tonesText, 86, PANEL_Y + 40, `Notas: ${chordToneNames(seg.name).join(' ')}`, { color: 'dim' });
      } else {
        placeText(tonesText, 86, PANEL_Y + 40, `Notas: ${segMidis(si).map(noteName).join(' ')}`, { color: 'dim' });
      }
      const nxt = segs[si + 1];
      placeText(nextText, 86, PANEL_Y + 50, nxt ? `LUEGO: ${nxt.name}` : '', { color: 'dim' });
    };

    // ---- events ----
    const offs: (() => void)[] = [];
    offs.push(
      session.on('countIn', (n) => {
        say(`CUENTA ${n}`, 'foam', []);
        countUntil = this.time.now + 700;
      }),
      session.on('go', () => {
        say('YA', 'lime', []);
        countUntil = this.time.now + 700;
      }),
      session.on('targetResolved', (r: ScoredTarget) => {
        const accepted = r.judgement === 'hit' || r.judgement === 'early' || r.judgement === 'late';
        lane.setResult(r.index, r.judgement, this.time.now);
        judged++;
        if (r.judgement === 'hit') hits++;
        const style = JUDGEMENT_STYLE[r.judgement];
        const stroke = lane.strokes[r.index];
        const seg = segs[lane.segmentAt(stroke.beat)];
        const lines: { text: string; color: PaletteKey }[] = [];
        if (stroke.first && !isBass && r.chord) {
          const f = chordFeedback(seg.name, r.chord, accepted);
          chordVerdict = accepted ? 'ok' : 'wrong';
          present = f.presentStrings;
          missing = f.missingStringIdx;
          lines.push(f.clean ? { text: 'Acorde limpio', color: 'lime' } : accepted ? { text: f.missingText || 'Suena, pero puede sonar más limpio', color: 'amber' } : { text: f.missingText || `No suena como ${chordLabel(seg.name)}`, color: 'amber' });
          if (f.foreignText) lines.push({ text: f.foreignText, color: 'violet' });
          if (!accepted && r.judgement === 'wrong') say(f.missing.length ? 'FALTA ALGO' : 'OTRO ACORDE', f.missing.length ? 'amber' : 'violet', lines);
          else say(style.label, style.color, lines);
        } else if (r.judgement === 'wrong' && isBass) {
          const heard = r.heard?.[0];
          say('OTRA NOTA', 'violet', heard === undefined ? [] : [{ text: `Tocaste ${noteName(heard)}`, color: 'amber' }, { text: `Era ${noteName(midiOf(r.index) ?? 0)}`, color: 'violet' }]);
          if (stroke.first) chordVerdict = 'wrong';
        } else {
          if (stroke.first) chordVerdict = accepted ? 'ok' : 'wrong';
          const tip = r.judgement === 'late' ? 'Un poco tarde: adelanta la mano' : r.judgement === 'early' ? 'Un poco pronto: espera el pulso' : r.judgement === 'miss' ? 'No se oyó: sigue con el siguiente' : '';
          say(style.label, style.color, tip ? [{ text: tip, color: 'foam' }] : []);
        }
      }),
      session.on('finished', () => {
        over = true;
        backing?.stop();
      }),
    );

    // ---- keys ----
    const kb = this.input.keyboard;
    kb?.on('keydown-H', () => {
      if (over || shownSeg < 0) return;
      if (isBass) hearChord(segMidis(shownSeg), 0.5, session.input.context);
      else hearChord(guitarMidis(shownSeg), 0.012, session.input.context);
    });

    // ---- drawing ----
    const redraw = () => {
      const beat = session.beat();
      const t = this.time.now;
      lane.draw(beat, t);
      // The chord on screen is the one at the hit line, a quarter of a beat early so the next shape can be prepared.
      const si = lane.segmentAt(beat + 0.25);
      if (si !== shownSeg) showSegment(si);
      g.clear();
      if (box) box.mark(g, present, missing, t);
      if (isBass) {
        const idx = session.currentIndex < 0 ? ex.targets.length - 1 : session.currentIndex;
        const tg = ex.targets[Math.min(idx, ex.targets.length - 1)];
        const pos = tg.kind.type === 'note' ? tg.kind.pos ?? null : null;
        drawBassTab(g, inst.id, 10, PANEL_Y + 18, pos, 'lime');
        placeText(noteNow, 10, PANEL_Y + 50, pos && tg.kind.type === 'note' ? `Ahora: ${noteName(tg.kind.midi)}` : '', { color: 'lime' });
      }
      placeText(headText, 206, PANEL_Y + 6, head, { scale: measureText(head) * 2 <= 106 ? 2 : 1, color: headColor });
      lineTexts.forEach((tx, i) => placeText(tx, 206, PANEL_Y + 24 + i * 9, msgs[i]?.text ?? '', { color: msgs[i]?.color ?? 'foam' }));
      placeText(countersText, 206, PANEL_Y + 54, `A TIEMPO ${hits}/${ex.targets.length}`, { color: 'dim' });
      if (t > countUntil && (head === 'YA' || head.startsWith('CUENTA'))) say('', 'dim', []);
      hooks.compas = {
        strokes: lane.strokes.map((s) => {
          const k = ex.targets[s.index].kind;
          return { index: s.index, beat: s.beat, dir: s.dir, kind: k.type, first: s.first, chord: segs[lane.segmentAt(s.beat)].name, midi: k.type === 'note' ? k.midi : null, result: lane.results[s.index] };
        }),
        chord: segs[si].name,
        next: segs[si + 1]?.name ?? '',
        judged,
        hits,
        chordVerdict,
        msg1: msgs[0]?.text ?? '',
        msg2: msgs[1]?.text ?? '',
        kick: isBass,
        bpm: ex.bpm ?? 60,
        over,
      };
    };
    this.events.on(Phaser.Scenes.Events.UPDATE, redraw);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.events.off(Phaser.Scenes.Events.UPDATE, redraw);
      offs.forEach((f) => f());
      backing?.stop();
      box?.destroy();
      lane.destroy();
      hooks.compas = null;
    });

    beginGame(this, data);
    // Bass: the kick drum from beat 0 (through the speakers; the metronome keeps counting).
    const ctx = session.input.context;
    if (isBass && ctx) {
      try {
        backing = playBuffer(ctx, renderKickTrack(kickBeats(ex), ex.bpm ?? 60, ctx.sampleRate), session.clock.beat0Time, KICK_VOLUME);
        echoKick(session.gate, ex, session.clock.beat0Time, session.input.outputLatency());
      } catch {
        backing = null;
      }
    }
  }
}
