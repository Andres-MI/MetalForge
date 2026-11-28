import Phaser from 'phaser';
import { wrapText } from '../art/font';
import { drawText, placeText } from '../art/text';
import { addBackground, enterScene, H, profileStore, W } from '../engine/kit';
import { hooks, type SongHook } from '../engine/hooks';
import { makeFakeControl } from '../game/fakePlayer';
import { openSession } from '../game/launch';
import { beginGame, showResults } from '../game/scene';
import type { GameSceneData } from '../game/types';
import { JUDGEMENT_STYLE, panel } from '../game/ui';
import type { Judgement } from '../model/exercise';
import { INSTRUMENTS, noteName, type InstrumentId } from '../model/instrument';
import { convertSong, sectionsOf, type SongPlan } from '../songs/convert';
import { SongLibrary, type SongMeta } from '../songs/library';
import { barAt, noteBoxWidth, pxPerBeat, stringRows, techniqueMark, visibleNotes, VIEW, xOfBeat } from '../songs/layout';
import { writeBest } from '../songs/progress';
import type { LoadedSong } from '../songs/read';
import type { Backing } from '../songs/synth';
import { paletteInt, STRING_COLOR_KEYS, type PaletteKey } from '../ui/palette';
import { fit } from './flow';
import { safeText } from './songs';

/** What the player chose for a song; kept in the registry between laps. */
export interface SongConfig {
  id: string;
  track: number;
  /** Index in the sections of the song, -1 = the whole song. */
  section: number;
  /** 0.5..1 in steps of 0.1. */
  speed: number;
  loop: boolean;
  climb: boolean;
  /** Volume of the rest of the band 0..1 (0 = no band at all). */
  band: number;
  /** The player's own track stays silent in the band. */
  muteTrack: boolean;
}

const SPEEDS = [0.5, 0.6, 0.7, 0.8, 0.9, 1];
const BANDS = [0, 0.4, 0.7, 1];
const CONFIG_KEY = 'songConfig';
const LOADED_KEY = 'songLoaded';
const BACKING_KEY = 'songBacking';
const LAP_KEY = 'songLap';
const pct = (x: number) => `${Math.round(x * 100)} %`;

interface RowDef {
  label: string;
  value: () => string;
  change: (d: number) => void;
  enabled?: () => boolean;
}

/**
 * Song player. Stage 1 (setup): track, section, speed, loop and band. Stage 2: the notes come toward the hit line like a tablature
 * turned into a game while the band plays the rest of the file; the round is one lap over the chosen range and ends in the common
 * results screen. Loop mode offers another lap at once, and "subir velocidad" adds 10 % after a lap with 90 % or more.
 * The audio: alphaTab's synthesizer renders the band ahead (`songs/synth.ts`) and it starts on the beat 0 of the GameClock.
 * The band comes out of the speakers and the microphone would hear it: headphones are recommended on the setup screen, the player's own
 * track is silenced by default, and the listen gate (which drops what the game itself makes sound) is NOT used because the band plays all the time.
 */
export class SongScene extends Phaser.Scene {
  private cfg!: SongConfig;
  private meta!: SongMeta;
  private loaded!: LoadedSong;
  private instrument: InstrumentId = 'guitar';
  private plan!: SongPlan;
  private ui: Phaser.GameObjects.GameObject[] = [];
  private row = 0;
  private warnIndex = -1;
  private stage: SongHook['stage'] = 'loading';
  private stopBacking: (() => void) | null = null;
  private starting = false;
  private notice = '';

  constructor() {
    super('song');
  }

  create(data: { id: string; autostart?: boolean }): void {
    enterScene(this, 'song');
    addBackground(this);
    this.ui = [];
    this.row = 0;
    this.warnIndex = -1;
    this.starting = false;
    this.stage = 'loading';
    this.notice = '';
    this.stopBacking = null;
    this.setupRows = [];
    this.registerKeys();
    this.instrument = profileStore(this).profile.instrument ?? 'guitar';
    hooks.song = this.hook(data.id);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.stopBacking?.();
      this.stopBacking = null;
      // The hook stays after the lap (the results screen is next): it keeps the last lap and the speed of the next one.
      if (hooks.song) hooks.song.stage = 'done';
    });
    this.input.keyboard?.on('keydown-ESC', () => {
      if (this.stage !== 'play') this.scene.start('songs');
    });
    this.status('Cargando la canción...');
    void this.boot(data);
  }

  // ---- loading ----

  private async boot(data: { id: string; autostart?: boolean }): Promise<void> {
    const store = profileStore(this);
    try {
      const lib = new SongLibrary(store.storage);
      const meta = await lib.get(data.id);
      const bytes = meta ? await lib.bytes(data.id) : undefined;
      if (!meta || !bytes) return this.fail('Esa canción ya no está en la biblioteca.');
      let loaded = (this.registry.get(LOADED_KEY) as { id: string; loaded: LoadedSong } | undefined)?.loaded;
      if (!loaded || loaded.data.id !== data.id) {
        // alphaTab is big: it is loaded here, when a song is opened.
        const { readFile } = await import('../songs/read');
        loaded = readFile(bytes);
        this.registry.set(LOADED_KEY, { id: data.id, loaded });
      }
      if (!this.scene.isActive()) return;
      this.meta = meta;
      this.loaded = loaded;
      this.cfg = this.initialConfig();
      this.refreshPlan();
      if (data.autostart) void this.play();
      else this.showSetup();
    } catch (e) {
      this.fail((e as Error).message || 'No se pudo abrir la canción.');
    }
  }

  private initialConfig(): SongConfig {
    const saved = this.registry.get(CONFIG_KEY) as SongConfig | undefined;
    const playable = this.meta.tracks.filter((t) => t.playable);
    const suggested = this.meta.suggested?.[this.instrument] ?? playable[0]?.index ?? 0;
    if (saved && saved.id === this.meta.id && playable.some((t) => t.index === saved.track)) return { ...saved };
    return { id: this.meta.id, track: suggested, section: -1, speed: 1, loop: false, climb: false, band: 0.7, muteTrack: true };
  }

  private fail(message: string): void {
    this.stage = 'error';
    this.clearUi();
    this.add2(drawText(this, W / 2, 70, 'No se pudo abrir', { scale: 2, color: 'amber', align: 'center' }));
    wrapText(message, 48).forEach((l, i) => this.add2(drawText(this, W / 2, 92 + i * 10, l, { color: 'foam', align: 'center' })));
    this.add2(drawText(this, W / 2, H - 10, 'Esc  volver a la biblioteca', { color: 'dim', align: 'center' }));
    if (hooks.song) Object.assign(hooks.song, { stage: 'error', error: message });
  }

  private status(text: string, progress?: number): void {
    this.clearUi();
    this.add2(drawText(this, W / 2, 84, text, { color: 'foam', align: 'center' }));
    if (progress !== undefined) {
      const g = this.add2(this.add.graphics());
      g.fillStyle(paletteInt('deep'), 1).fillRect(60, 100, 200, 6);
      g.fillStyle(paletteInt('rose'), 1).fillRect(60, 100, Math.round(200 * progress), 6);
    }
  }

  private add2<T extends Phaser.GameObjects.GameObject>(o: T): T {
    this.ui.push(o);
    return o;
  }

  private clearUi(): void {
    this.ui.forEach((o) => o.destroy());
    this.ui = [];
  }

  private hook(id: string): SongHook {
    return {
      stage: 'loading', id, title: '', track: 0, trackName: '', tracks: [], section: -1, sectionName: '', speed: 1, loop: false, climb: false, band: 0.7, muteTrack: true,
      warnings: [], plan: null, lap: (this.registry.get(LAP_KEY) as number | undefined) ?? 0, nextSpeed: null, audio: null, beat: 0, bar: 0, resolved: 0, banner: '', last: null, error: '',
    };
  }

  private syncHook(): void {
    const h = hooks.song;
    if (!h || !this.cfg) return;
    const track = this.loaded.data.tracks[this.cfg.track];
    const sections = sectionsOf(this.loaded.data);
    Object.assign(h, {
      stage: this.stage, title: this.meta.title, track: this.cfg.track, trackName: track?.name ?? '', tracks: this.meta.tracks.filter((t) => t.playable).map((t) => t.name),
      section: this.cfg.section, sectionName: this.cfg.section < 0 ? 'Toda la canción' : sections[this.cfg.section]?.name ?? '', speed: this.cfg.speed, loop: this.cfg.loop,
      climb: this.cfg.climb, band: this.cfg.band, muteTrack: this.cfg.muteTrack, warnings: this.plan.warnings.map((w) => w.text),
      plan: { targets: this.plan.counts.targets, chords: this.plan.counts.chords, techniques: this.plan.counts.techniques, impossible: this.plan.counts.impossible, dead: this.plan.counts.dead, bpm: this.plan.exercise.bpm ?? 0, fromBar: this.plan.fromBar, toBar: this.plan.toBar, bars: this.loaded.data.bars.length, techniqueBeats: this.plan.notes.filter((n) => n.kind === 'technique').map((n) => n.beat), chordBeats: this.plan.notes.filter((n) => n.kind === 'chord').map((n) => n.beat) },
    });
  }

  private refreshPlan(): void {
    const sections = sectionsOf(this.loaded.data);
    const sec = this.cfg.section >= 0 ? sections[this.cfg.section] : undefined;
    this.plan = convertSong(this.loaded.data, { track: this.cfg.track, instrument: this.instrument, fromBar: sec?.from, toBar: sec?.to, speed: this.cfg.speed });
    this.registry.set(CONFIG_KEY, this.cfg);
    this.syncHook();
  }

  // ---- setup screen ----

  private rows(): RowDef[] {
    const tracks = this.meta.tracks.filter((t) => t.playable);
    const sections = sectionsOf(this.loaded.data);
    const cycle = <T,>(list: T[], cur: T, d: number): T => list[(list.indexOf(cur) + d + list.length) % list.length];
    return [
      { label: 'Pista', value: () => safeText(this.loaded.data.tracks[this.cfg.track].name), change: (d) => (this.cfg.track = cycle(tracks.map((t) => t.index), this.cfg.track, d)) },
      { label: 'Sección', value: () => (this.cfg.section < 0 ? 'Toda la canción' : safeText(sections[this.cfg.section].name)), change: (d) => (this.cfg.section = cycle([-1, ...sections.map((s) => s.index)], this.cfg.section, d)) },
      { label: 'Velocidad', value: () => pct(this.cfg.speed), change: (d) => (this.cfg.speed = cycle(SPEEDS, this.cfg.speed, d)) },
      { label: 'Bucle', value: () => (this.cfg.loop ? 'sí, otra vuelta al acabar' : 'no'), change: () => (this.cfg.loop = !this.cfg.loop) },
      { label: 'Subir velocidad', value: () => (this.cfg.climb ? 'sí, +10 % con 90 % o más' : 'no'), change: () => (this.cfg.climb = !this.cfg.climb), enabled: () => this.cfg.loop },
      { label: 'Banda', value: () => (this.cfg.band === 0 ? 'sin banda' : pct(this.cfg.band)), change: (d) => (this.cfg.band = cycle(BANDS, this.cfg.band, d)) },
      { label: 'Tu pista', value: () => (this.cfg.muteTrack ? 'silenciada en la banda' : 'suena en la banda'), change: () => (this.cfg.muteTrack = !this.cfg.muteTrack), enabled: () => this.cfg.band > 0 },
    ];
  }

  private showSetup(): void {
    this.stage = 'setup';
    this.clearUi();
    this.refreshPlan();
    this.setupRows = this.rows();
    this.drawSetup(this.setupRows);
  }

  private registerKeys(): void {
    const kb = this.input.keyboard;
    if (!kb) return;
    const act = (fn: () => void) => () => this.stage === 'setup' && fn();
    kb.on('keydown-UP', act(() => (this.nextRow(-1, this.setupRows), this.drawSetup(this.setupRows))));
    kb.on('keydown-DOWN', act(() => (this.nextRow(1, this.setupRows), this.drawSetup(this.setupRows))));
    kb.on('keydown-LEFT', act(() => this.changeRow(this.setupRows, -1)));
    kb.on('keydown-RIGHT', act(() => this.changeRow(this.setupRows, 1)));
    kb.on('keydown-ENTER', act(() => void this.play()));
    kb.on('keydown-SPACE', act(() => void this.play()));
    kb.on('keydown-W', act(() => ((this.warnIndex = this.warnIndex + 1 >= this.plan.warnings.length ? -1 : this.warnIndex + 1), this.drawSetup(this.setupRows))));
  }

  private setupRows: RowDef[] = [];

  private nextRow(d: number, rows: RowDef[]): void {
    // The rows that are off are skipped; the last "row" is the Tocar button.
    const n = rows.length + 1;
    let r = this.row;
    for (let k = 0; k < n; k++) {
      r = (r + d + n) % n;
      if (r === rows.length || (rows[r].enabled?.() ?? true)) break;
    }
    this.row = r;
  }

  private changeRow(rows: RowDef[], d: number): void {
    const r = rows[this.row];
    if (!r || !(r.enabled?.() ?? true)) return;
    r.change(d);
    if (this.cfg.band === 0) this.cfg.muteTrack = true;
    this.warnIndex = -1;
    this.refreshPlan();
    this.drawSetup(rows);
  }

  private drawSetup(rows: RowDef[]): void {
    this.clearUi();
    const m = this.meta;
    this.add2(drawText(this, 8, 6, fit(safeText(m.title).toUpperCase(), 230), { scale: 2, color: 'rose' }));
    this.add2(drawText(this, W - 8, 8, 'Esc biblioteca', { color: 'dim', align: 'right' }));
    this.add2(drawText(this, 8, 24, fit(`${safeText(m.artist || 'Sin artista')} · ${INSTRUMENTS[this.instrument].label}`, W - 16), { color: 'dim' }));
    const g = this.add2(this.add.graphics());
    rows.forEach((r, i) => {
      const y = 34 + i * 10;
      const on = r.enabled?.() ?? true;
      const sel = i === this.row;
      if (sel) panel(g, 6, y - 3, W - 12, 10, 'rose', 'deep', 0.9);
      this.add2(drawText(this, 12, y, r.label, { color: !on ? 'dim' : sel ? 'foam' : 'dim' }));
      this.add2(drawText(this, 120, y, `${sel && on ? '< ' : '  '}${fit(r.value(), 150)}${sel && on ? ' >' : ''}`, { color: !on ? 'dim' : sel ? 'rose' : 'foam' }));
    });
    const by = 34 + rows.length * 10 + 3;
    const play = this.row === rows.length;
    if (play) panel(g, 6, by - 3, W - 12, 13, 'lime', 'deep', 0.9);
    this.add2(drawText(this, W / 2, by + 1, `TOCAR  ·  ${this.plan.counts.targets} notas  ·  ${this.plan.exercise.bpm} bpm`, { color: play ? 'lime' : 'foam', align: 'center' }));

    // Warnings and the headphones advice.
    const wy = by + 15;
    panel(g, 6, wy - 3, W - 12, H - wy - 13, 'dim', 'abyss', 0.8);
    const ws = this.plan.warnings;
    if (this.warnIndex >= 0 && ws[this.warnIndex]) {
      const w = ws[this.warnIndex];
      this.add2(drawText(this, 12, wy, `Aviso ${this.warnIndex + 1}/${ws.length}: ${fit(w.text, W - 90)}`, { color: 'amber' }));
      wrapText(w.detail, 49).slice(0, 4).forEach((l, i) => this.add2(drawText(this, 12, wy + 10 + i * 8, l, { color: 'foam' })));
    } else {
      let y = wy;
      if (this.cfg.band > 0) {
        this.add2(drawText(this, 12, y, 'Usa auriculares: la banda suena por los altavoces', { color: 'cyan' }));
        this.add2(drawText(this, 12, y + 9, 'y el micrófono la oiría como si la tocaras tú.', { color: 'cyan' }));
        y += 20;
      }
      if (ws.length) {
        this.add2(drawText(this, 12, y, fit(`! ${ws[0].text}`, W - 24), { color: 'amber' }));
        if (ws.length > 1) this.add2(drawText(this, 12, y + 9, fit(`! ${ws[1].text}`, W - 24), { color: 'amber' }));
      } else if (this.cfg.band === 0) this.add2(drawText(this, 12, y, 'Sin avisos para esta pista.', { color: 'lime' }));
    }
    const latency = profileStore(this).profile.settings.latencyOffset;
    this.add2(drawText(this, W / 2, H - 10, `↑↓ elegir  ←→ cambiar  Enter tocar${ws.length ? '  W avisos' : ''}${latency === undefined ? '' : ''}`, { color: 'dim', align: 'center' }));
    if (latency === undefined && !hooks.useFakeInput) this.add2(drawText(this, W - 8, 24, 'sin calibrar (C en el salón)', { color: 'amber', align: 'right' }));
    this.syncHook();
  }

  // ---- the round ----

  private async play(): Promise<void> {
    if (this.starting || this.stage === 'play') return;
    this.starting = true;
    const cfg = this.cfg;
    this.refreshPlan();
    const plan = this.plan;
    if (!plan.exercise.targets.length) {
      this.starting = false;
      this.notice = 'Esa pista no tiene notas que tu instrumento pueda tocar en este tramo.';
      this.drawSetup(this.setupRows.length ? this.setupRows : this.rows());
      this.add2(drawText(this, W / 2, H - 22, this.notice, { color: 'amber', align: 'center' }));
      return;
    }
    // The band, rendered ahead (alphaTab's synthesizer, loaded now).
    let backing: Backing | null = null;
    const renderMs = { t: 0 };
    if (cfg.band > 0) {
      this.stage = 'rendering';
      this.syncHook();
      this.status('Preparando la banda...', 0);
      const key = `${this.meta.id}|${cfg.track}|${plan.fromBar}-${plan.toBar}|${cfg.speed}|${cfg.muteTrack}`;
      const cached = this.registry.get(BACKING_KEY) as { key: string; backing: Backing } | undefined;
      if (cached?.key === key) backing = cached.backing;
      else {
        const t0 = performance.now();
        try {
          const synth = await import('../songs/synth');
          const sf2 = await synth.loadSoundFont();
          backing = await synth.renderBacking(this.loaded, sf2, {
            fromBar: plan.fromBar,
            toBar: plan.toBar,
            speed: cfg.speed,
            mute: cfg.muteTrack ? [cfg.track] : [],
            sampleRate: 48000,
            onProgress: (p) => this.scene.isActive() && this.stage === 'rendering' && this.status('Preparando la banda...', p),
          });
          this.registry.set(BACKING_KEY, { key, backing });
        } catch (e) {
          console.error('band', e);
          backing = null;
          this.notice = 'La banda no se pudo preparar: se toca sin ella.';
        }
        renderMs.t = performance.now() - t0;
      }
      if (!this.scene.isActive()) return;
    }
    const opened = await openSession(this, plan.exercise, true);
    if (!this.scene.isActive()) return;
    if (typeof opened === 'string' || opened === null) {
      this.starting = false;
      this.stage = 'setup';
      this.showSetup();
      if (typeof opened === 'string') this.add2(drawText(this, W / 2, H - 22, opened, { color: 'amber', align: 'center' }));
      return;
    }
    const { session, fake } = opened;
    hooks.fake = fake ? makeFakeControl(session, fake) : null;
    // The band keeps the time (and a file with tempo changes would drift off a constant click): the metronome only sounds the count-in.
    const constantTempo = new Set(this.loaded.data.tempos.map((t) => t.bpm)).size === 1;
    if (cfg.band > 0 || !constantTempo) session.on('go', () => session.metronome.setMuted(true));
    this.stage = 'play';
    this.clearUi();
    const lap = ((this.registry.get(LAP_KEY) as number | undefined) ?? 0) + 1;
    this.registry.set(LAP_KEY, lap);
    if (hooks.song) {
      hooks.song.lap = lap;
      hooks.song.nextSpeed = null;
      hooks.song.audio = backing ? { renderMs: Math.round(renderMs.t), seconds: backing.seconds, peak: backing.peak, muted: backing.mutedChannels, started: false } : null;
    }
    this.syncHook();
    this.drawRound(session, plan);
    const data: GameSceneData = { params: { gameId: 'song', level: 0 }, mode: 'practice', skill: 'songs', level: 0, exercise: plan.exercise, session };
    beginGame(this, data, { manual: true, escScene: 'songs' });
    // The band starts on beat 0 of the clock, the moment the metronome's count-in ends.
    const ctx = session.input.context;
    if (backing && ctx) {
      const synth = await import('../songs/synth');
      if (this.scene.isActive()) {
        this.stopBacking = synth.playBacking(ctx, synth.toAudioBuffer(ctx, backing), session.clock.beat0Time, cfg.band);
        if (hooks.song?.audio) hooks.song.audio.started = true;
      }
    }
  }

  private drawRound(session: GameSceneData['session'], plan: SongPlan): void {
    const cfg = this.cfg;
    const inst = INSTRUMENTS[this.instrument];
    const rows = stringRows(inst.openStrings.length);
    const bpm = plan.exercise.bpm ?? 60;
    const ppb = pxPerBeat(bpm);
    const notes = plan.notes;
    const marks = new Map<number, { judgement: Judgement; at: number }>();
    const sections = sectionsOf(this.loaded.data);
    const sectionName = cfg.section < 0 ? 'Toda la canción' : sections[cfg.section]?.name ?? '';
    let resolved = 0;
    let credit = 0;
    let streak = 0;
    let flash: { judgement: Judgement; deltaMs: number; at: number } | null = null;
    const endBeat = plan.bars.length ? plan.bars[plan.bars.length - 1].endBeat : 1;

    // Static texts.
    drawText(this, 8, 5, fit(safeText(this.meta.title).toUpperCase(), 160), { color: 'rose' });
    const right = drawText(this, W - 8, 5, '', { color: 'foam', align: 'right' });
    drawText(this, 8, 15, fit(`${safeText(sectionName)} · ${safeText(this.loaded.data.tracks[cfg.track].name)}`, 200), { color: 'dim' });
    const bandText = drawText(this, W - 8, 15, '', { color: 'dim', align: 'right' });
    const count = drawText(this, W / 2, 124, '', { scale: 3, color: 'lime', align: 'center', depth: 8 });
    const verdict = drawText(this, VIEW.hitX, 126, '', { scale: 2, color: 'foam', align: 'center', depth: 6 });
    const detail = drawText(this, VIEW.hitX, 142, '', { color: 'foam', align: 'center', depth: 6 });
    const stats = drawText(this, W - 8, 128, '', { color: 'foam', align: 'right', depth: 6 });
    const stats2 = drawText(this, W - 8, 140, '', { color: 'dim', align: 'right', depth: 6 });
    drawText(this, W / 2, H - 9, 'Esc salir a la biblioteca', { color: 'dim', align: 'center', depth: 6 });
    placeText(bandText, W - 8, 15, cfg.band > 0 ? `banda ${pct(cfg.band)}${cfg.muteTrack ? '' : ' con tu pista'}` : 'sin banda', { color: 'dim', align: 'right' });

    const bg = this.add.graphics().setDepth(1);
    panel(bg, 4, VIEW.laneTop - 4, W - 8, VIEW.laneH + 8, 'water', 'deep', 0.85);
    const g = this.add.graphics().setDepth(5);
    // String names at the left edge (in the colour of the string).
    inst.openStrings.forEach((open, s) => drawText(this, 3, rows[s] - 3, noteName(open).slice(0, 3), { color: STRING_COLOR_KEYS[s % STRING_COLOR_KEYS.length], depth: 6 }));

    // A pool of texts for the fret numbers, chord names and technique marks (re-used every frame).
    const pool: Phaser.GameObjects.BitmapText[] = [];
    let used = 0;
    const label = (text: string, x: number, y: number, color: PaletteKey, align: 'left' | 'center' = 'center'): void => {
      let t = pool[used];
      if (!t) {
        t = drawText(this, 0, 0, '', { depth: 7 });
        pool.push(t);
      }
      used++;
      t.setVisible(true);
      placeText(t, x, y, text, { color, align });
    };

    session.on('countIn', (b) => placeText(count, W / 2, 124, String(session.clock.countInBeats - b + 1), { scale: 3, color: b === session.clock.countInBeats ? 'lime' : 'foam', align: 'center' }));
    session.on('go', () => placeText(count, W / 2, 124, '', { scale: 3 }));
    const unsub = session.on('targetResolved', (r) => {
      marks.set(r.index, { judgement: r.judgement, at: this.time.now });
      resolved++;
      const ok = r.judgement === 'hit' || r.judgement === 'early' || r.judgement === 'late';
      credit += r.judgement === 'hit' ? 1 : ok ? 0.5 : 0;
      streak = ok ? streak + 1 : 0;
      flash = { judgement: r.judgement, deltaMs: r.delta * 1000, at: this.time.now };
      hooks.judged.push({ index: r.index, judgement: r.judgement, deltaMs: Math.round(r.delta * 1000), heard: r.heard });
      if (hooks.song) hooks.song.resolved = resolved;
    });
    session.on('finished', (summary) => {
      unsub();
      placeText(count, W / 2, 124, 'FIN', { scale: 3, color: 'cyan', align: 'center' });
      void this.finishLap(summary);
    });

    const boxColor = (s: number): PaletteKey => STRING_COLOR_KEYS[s % STRING_COLOR_KEYS.length];
    const redraw = () => {
      const beat = session.beat();
      g.clear();
      used = 0;
      // Strings and bar lines.
      rows.forEach((y, s) => g.fillStyle(paletteInt(boxColor(s)), 0.28).fillRect(VIEW.left, y, VIEW.right - VIEW.left, 1));
      const bi = barAt(plan.bars, Math.max(0, beat));
      for (let b = Math.max(0, bi - 1); b < plan.bars.length; b++) {
        const x = xOfBeat(plan.bars[b].startBeat, beat, bpm);
        if (x > VIEW.right) break;
        if (x < VIEW.left) continue;
        g.fillStyle(paletteInt('dim'), 1).fillRect(x, VIEW.laneTop, 1, VIEW.laneH);
        label(String(plan.bars[b].index + 1), x + 2, VIEW.laneTop + VIEW.laneH + 2, 'dim', 'left');
      }
      // Hit line.
      const pulse = 1 - Math.min(1, Math.max(0, beat - Math.floor(beat)) * 2.5);
      g.fillStyle(paletteInt('cyan'), 0.12 + 0.16 * pulse).fillRect(VIEW.hitX - 5, VIEW.laneTop, 11, VIEW.laneH);
      g.fillStyle(paletteInt('cyan'), 1).fillRect(VIEW.hitX, VIEW.laneTop - 2, 1, VIEW.laneH + 4);

      const [a, b] = visibleNotes(notes, beat, bpm);
      let lastChordX = -99;
      for (let i = a; i < b; i++) {
        const n = notes[i];
        const x = xOfBeat(n.beat, beat, bpm);
        const mark = n.target >= 0 ? marks.get(n.target) : undefined;
        const age = mark ? this.time.now - mark.at : 0;
        const passed = x < VIEW.hitX - 4;
        const fade = passed ? Math.max(0, 1 - (VIEW.hitX - 4 - x) / 40) : 1;
        if (fade <= 0) continue;
        if (n.kind === 'skipped') {
          const y = VIEW.laneTop + VIEW.laneH / 2;
          g.fillStyle(paletteInt('dim'), 0.55 * fade).fillRect(x - 4, y - 4, 9, 9);
          label(n.reason === 'dead' ? 'x' : '?', x, y - 3, 'abyss');
          continue;
        }
        const state: PaletteKey | null = mark ? (mark.judgement === 'hit' ? 'lime' : mark.judgement === 'early' ? 'amber' : mark.judgement === 'late' ? 'magenta' : mark.judgement === 'wrong' ? 'violet' : null) : null;
        const miss = mark?.judgement === 'miss';
        const alpha = (miss ? 0.3 : 1) * fade;
        // Boxes: one per position (a chord has several, joined by a line).
        const positions = n.kind === 'technique' ? n.positions.slice(0, 1) : n.positions;
        if (positions.length > 1) {
          const ys = positions.map((p) => rows[p.string]);
          g.fillStyle(paletteInt('foam'), 0.7 * fade).fillRect(x, Math.min(...ys), 1, Math.max(...ys) - Math.min(...ys));
        }
        // A technique draws its move: a line to where the pitch ends up.
        if (n.kind === 'technique' && n.positions.length > 1 && n.technique !== 'bend') {
          const last = n.positions[n.positions.length - 1];
          const x2 = Math.round(x + Math.max(0.5, n.beats - 0.5) * ppb);
          const y1 = rows[positions[0].string];
          g.fillStyle(paletteInt(boxColor(positions[0].string)), 0.7 * fade).fillRect(x, y1 - 1, Math.max(1, x2 - x), 3);
          const w2 = noteBoxWidth(last.fret);
          g.lineStyle(1, paletteInt(boxColor(last.string)), alpha).strokeRect(x2 - (w2 >> 1) + 0.5, rows[last.string] - 4 + 0.5, w2 - 1, 8);
          label(String(last.fret), x2, rows[last.string] - 3, boxColor(last.string));
        }
        positions.forEach((p) => {
          const w = noteBoxWidth(p.fret);
          const y = rows[p.string];
          g.fillStyle(paletteInt('abyss'), alpha).fillRect(x - (w >> 1) - 1, y - 5, w + 2, 11);
          g.fillStyle(paletteInt(boxColor(p.string)), alpha).fillRect(x - (w >> 1), y - 4, w, 9);
          if (state && age < 900 && !passed) g.lineStyle(1, paletteInt(state), Math.max(0, 1 - age / 900)).strokeRect(x - (w >> 1) - 1.5, y - 5.5, w + 3, 12);
          if (state && passed) g.fillStyle(paletteInt(state), 0.9 * fade).fillRect(x - (w >> 1), y + 5, w, 1);
          label(String(p.fret), x, y - 3, 'abyss');
        });
        if (n.kind === 'technique') {
          const p = n.positions[0];
          const y = p ? rows[p.string] : VIEW.laneTop + VIEW.laneH / 2;
          const bend = n.technique === 'bend';
          label(techniqueMark(n), x + (positions.length ? (noteBoxWidth(p?.fret ?? 0) >> 1) + 4 : 0), y - 12, 'foam');
          if (bend) {
            g.fillStyle(paletteInt('foam'), fade).fillRect(x + 4, y - 9, 1, 4);
          }
        }
        if (n.kind === 'chord' && n.label && x - lastChordX > 30) {
          label(safeText(n.label), x, VIEW.laneTop - 11, 'amber');
          lastChordX = x;
        }
      }
      for (let k = used; k < pool.length; k++) pool[k].setVisible(false);

      // Verdict, stats and progress.
      const age = flash ? this.time.now - flash.at : 1e9;
      if (flash && age < 1100) {
        const st = JUDGEMENT_STYLE[flash.judgement];
        const al = age < 800 ? 1 : 1 - (age - 800) / 300;
        placeText(verdict, VIEW.hitX, 126, st.label, { scale: 2, color: st.color, align: 'center' });
        placeText(detail, VIEW.hitX, 144, flash.judgement === 'miss' ? 'no se oyó nada' : `${flash.deltaMs > 0 ? '+' : ''}${Math.round(flash.deltaMs)} ms`, { color: st.color, align: 'center' });
        verdict.setAlpha(al);
        detail.setAlpha(al);
      } else {
        verdict.setAlpha(0);
        detail.setAlpha(0);
      }
      const accuracy = resolved ? Math.round((credit / resolved) * 100) : 0;
      placeText(stats, W - 8, 128, resolved ? `PRECISIÓN ${accuracy} %` : 'PRECISIÓN -', { color: accuracy >= 85 ? 'lime' : 'foam', align: 'right' });
      placeText(stats2, W - 8, 140, `${resolved}/${plan.exercise.targets.length} notas  racha ${streak}`, { color: 'dim', align: 'right' });
      const bar = plan.bars[barAt(plan.bars, Math.max(0, beat))];
      placeText(right, W - 8, 5, `COMPÁS ${(bar?.index ?? 0) + 1}/${this.loaded.data.bars.length}  ${pct(cfg.speed)}  ${plan.exercise.bpm} bpm`, { color: 'foam', align: 'right' });
      const frac = Math.max(0, Math.min(1, beat / endBeat));
      g.fillStyle(paletteInt('deep'), 1).fillRect(8, H - 20, W - 16, 4);
      g.fillStyle(paletteInt('rose'), 1).fillRect(8, H - 20, Math.round((W - 16) * frac), 4);
      if (hooks.song) {
        hooks.song.beat = beat;
        hooks.song.bar = (bar?.index ?? 0) + 1;
        hooks.song.banner = count.text;
      }
    };
    this.events.on(Phaser.Scenes.Events.UPDATE, redraw);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.events.off(Phaser.Scenes.Events.UPDATE, redraw));
  }

  /** The lap ended: the best round is stored, the next lap's speed decided and the common results screen shown. */
  private async finishLap(summary: NonNullable<GameSceneData['session']['summary']>): Promise<void> {
    const cfg = this.cfg;
    const store = profileStore(this);
    try {
      const blob = await store.getProgress(this.instrument);
      const w = writeBest(blob, this.meta.id, cfg.track, cfg.speed, { stars: summary.stars, accuracy: summary.accuracy, at: Date.now() }, cfg.section >= 0 ? cfg.section : undefined);
      if (w.improved) await store.saveProgress(this.instrument, w.blob);
    } catch {
      /* the round still counts in the mastery */
    }
    const climbs = cfg.loop && cfg.climb && summary.accuracy >= 0.9 && cfg.speed < 1;
    const nextSpeed = climbs ? SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(cfg.speed) + 1)] : cfg.speed;
    if (hooks.song) {
      hooks.song.nextSpeed = nextSpeed;
      hooks.song.last = { accuracy: summary.accuracy, stars: summary.stars, speed: cfg.speed, section: cfg.section };
    }
    if (!this.scene.isActive()) return;
    const sections = sectionsOf(this.loaded.data);
    const next: SongConfig = { ...cfg, speed: nextSpeed };
    const id = this.meta.id;
    const again = (scene: Phaser.Scene, autostart: boolean) => {
      scene.registry.set(CONFIG_KEY, next);
      scene.scene.start('song', { id, autostart });
    };
    showResults(
      this,
      {
        params: { gameId: 'song', level: 0 },
        mode: 'practice',
        level: 0,
        skill: 'songs',
        summary,
        song: {
          title: safeText(this.meta.title),
          detail: `${cfg.section < 0 ? 'toda' : safeText(sections[cfg.section]?.name ?? '')} · ${pct(cfg.speed)}`,
          accent: 'rose',
          note: climbs ? `Más de 90 %: la próxima vuelta sube a ${pct(nextSpeed)}` : cfg.loop ? `Siguiente vuelta a ${pct(nextSpeed)}` : undefined,
          buttons: [
            { id: 'repeat', label: cfg.loop ? (climbs ? `Vuelta ${pct(nextSpeed)}` : 'Otra vuelta') : 'Repetir', run: (s) => again(s, true) },
            { id: 'setup', label: 'Ajustes', run: (s) => again(s, false) },
            { id: 'library', label: 'Biblioteca', run: (s) => s.scene.start('songs') },
            { id: 'hub', label: 'Salón', run: (s) => s.scene.start('hub') },
          ],
        },
      },
      1200,
    );
  }
}
