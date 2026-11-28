import Phaser from 'phaser';
import { hasGlyph, wrapText } from '../art/font';
import { drawText } from '../art/text';
import { addBackground, enterScene, H, profileStore, W } from '../engine/kit';
import { hooks } from '../engine/hooks';
import { scrollTop, windowLabel } from '../engine/listWindow';
import { readMastery } from '../game/progressBlob';
import { panel, star } from '../game/ui';
import type { InstrumentId } from '../model/instrument';
import { suggestTrackOf, type SongMeta, SongLibrary } from '../songs/library';
import { bestOfTrack, forgetSong, heatOf, weakest, type HeatSection } from '../songs/progress';
import { paletteInt } from '../ui/palette';
import { fit } from './flow';

const ROWS = 5;
const ROW_H = 14;
const LIST_Y = 26;

/** Text the pixel font can draw: anything else becomes "?". */
export function safeText(s: string): string {
  return [...s].map((c) => (hasGlyph(c) ? c : c === '\t' ? ' ' : '?')).join('');
}

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, '0')}`;

/**
 * The song library: the files the player loaded (button A, or dragging a file onto the window), with the best round and a heat map of
 * the sections. Enter plays the selected song (scene `song`), Supr deletes it after a confirmation.
 */
export class SongsScene extends Phaser.Scene {
  private library!: SongLibrary;
  private items: SongMeta[] = [];
  private index = 0;
  private top = 0;
  private mode: 'list' | 'confirm' | 'busy' = 'list';
  private message = '';
  private messageColor: 'dim' | 'lime' | 'amber' = 'dim';
  private blob: unknown;
  private dyn: Phaser.GameObjects.GameObject[] = [];
  private input_: HTMLInputElement | null = null;
  private heat: HeatSection[] = [];
  private instrument: InstrumentId = 'guitar';

  constructor() {
    super('songs');
  }

  create(): void {
    enterScene(this, 'songs');
    addBackground(this);
    const store = profileStore(this);
    this.library = new SongLibrary(store.storage);
    this.instrument = store.profile.instrument ?? 'guitar';
    this.index = 0;
    this.top = 0;
    this.mode = 'list';
    this.message = '';
    this.dyn = [];

    drawText(this, 8, 8, 'CANCIONES', { scale: 2, color: 'rose' });
    drawText(this, W - 8, 8, 'Esc salón', { color: 'dim', align: 'right' });

    // Hidden file picker (button A) and drag & drop onto the window.
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.gp,.gp3,.gp4,.gp5,.gpx';
    input.multiple = true;
    input.id = 'metalforge-song-file';
    input.style.display = 'none';
    input.addEventListener('change', () => {
      void this.importFiles([...(input.files ?? [])]);
      input.value = '';
    });
    document.body.appendChild(input);
    this.input_ = input;
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      void this.importFiles([...(e.dataTransfer?.files ?? [])]);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
      input.remove();
      this.input_ = null;
      hooks.songs = null;
    });

    const kb = this.input.keyboard!;
    kb.on('keydown-UP', () => this.move(-1));
    kb.on('keydown-DOWN', () => this.move(1));
    kb.on('keydown-ENTER', () => this.enter());
    kb.on('keydown-A', () => this.mode === 'list' && this.input_?.click());
    kb.on('keydown-DELETE', () => this.askDelete());
    kb.on('keydown-BACKSPACE', () => this.askDelete());
    kb.on('keydown-ESC', () => {
      if (this.mode === 'confirm') this.setMode('list', '');
      else if (this.mode === 'list') this.scene.start('hub');
    });

    void this.reload();
  }

  private async reload(keep?: string): Promise<void> {
    const store = profileStore(this);
    this.items = await this.library.list();
    this.blob = await store.getProgress(this.instrument);
    if (!this.scene.isActive()) return;
    if (keep) this.index = Math.max(0, this.items.findIndex((m) => m.id === keep));
    this.index = Math.min(this.index, Math.max(0, this.items.length - 1));
    this.render();
  }

  private setMode(mode: SongsScene['mode'], message: string, color: SongsScene['messageColor'] = 'dim'): void {
    this.mode = mode;
    this.message = message;
    this.messageColor = color;
    this.render();
  }

  private move(d: number): void {
    if (this.mode !== 'list' || !this.items.length) return;
    this.index = (this.index + d + this.items.length) % this.items.length;
    this.message = '';
    this.render();
  }

  private enter(): void {
    const m = this.items[this.index];
    if (this.mode === 'confirm' && m) void this.remove(m);
    else if (this.mode === 'list' && m) this.scene.start('song', { id: m.id });
  }

  private askDelete(): void {
    const m = this.items[this.index];
    if (this.mode !== 'list' || !m) return;
    this.setMode('confirm', `¿Borrar "${safeText(m.title)}"? Enter = borrar, Esc = no`, 'amber');
  }

  private async remove(m: SongMeta): Promise<void> {
    const store = profileStore(this);
    await this.library.remove(m.id);
    // What the profile remembers of the song goes too (best rounds and the items of its bars).
    for (const inst of ['guitar', 'bass4', 'bass5'] as InstrumentId[]) {
      const blob = await store.getProgress(inst);
      if (blob) await store.saveProgress(inst, forgetSong(blob, m.id));
    }
    this.mode = 'list';
    this.message = 'Canción borrada.';
    this.messageColor = 'lime';
    await this.reload();
  }

  private async importFiles(files: File[]): Promise<void> {
    if (!files.length || this.mode === 'busy') return;
    this.setMode('busy', 'Leyendo el archivo...', 'dim');
    // alphaTab is big: it is loaded here, the first time a file arrives.
    const { importSongFile } = await import('../songs/importer');
    let last: SongMeta | undefined;
    let ok = 0;
    let failure = '';
    for (const f of files) {
      const r = await importSongFile(this.library, f, Date.now());
      if (r.ok) {
        ok++;
        last = r.meta;
      } else failure = `${safeText(f.name)}: ${r.message}`;
    }
    if (!this.scene.isActive()) return;
    this.mode = 'list';
    this.message = failure || (ok === 1 && last ? `Añadida: ${safeText(last.title)}` : `Añadidas ${ok} canciones`);
    this.messageColor = failure ? 'amber' : 'lime';
    await this.reload(last?.id);
  }

  private render(): void {
    this.dyn.forEach((o) => o.destroy());
    this.dyn = [];
    const add = <T extends Phaser.GameObjects.GameObject>(o: T): T => {
      this.dyn.push(o);
      return o;
    };
    const inst = this.instrument;
    const now = Date.now();
    const mastery = readMastery(this.blob);
    const frame = add(this.add.graphics());
    panel(frame, 4, LIST_Y - 2, W - 8, ROWS * ROW_H + 4, 'dim', 'abyss', 0.85);

    this.top = scrollTop(this.top, this.index, this.items.length, ROWS);
    const label = windowLabel(this.top, this.items.length, ROWS);
    add(drawText(this, W - 8, 18, label, { color: 'dim', align: 'right' }));

    const bests = this.items.map((m) => {
      let best: { stars: number; speed: number } | null = null;
      for (const t of m.tracks) {
        const b = t.playable ? bestOfTrack(this.blob, m.id, t.index) : null;
        if (b && (!best || b.stars > best.stars)) best = { stars: b.stars, speed: b.speed };
      }
      return best;
    });

    if (!this.items.length) {
      add(drawText(this, W / 2, LIST_Y + 14, 'Todavía no hay canciones.', { color: 'foam', align: 'center' }));
      add(drawText(this, W / 2, LIST_Y + 28, 'Pulsa A o arrastra a la ventana un archivo', { color: 'dim', align: 'center' }));
      add(drawText(this, W / 2, LIST_Y + 38, 'de Guitar Pro (.gp .gp3 .gp4 .gp5 .gpx).', { color: 'dim', align: 'center' }));
      add(drawText(this, W / 2, LIST_Y + 54, 'Los archivos se guardan en tu perfil.', { color: 'dim', align: 'center' }));
    }
    for (let r = 0; r < ROWS; r++) {
      const i = this.top + r;
      const m = this.items[i];
      if (!m) break;
      const y = LIST_Y + r * ROW_H;
      const sel = i === this.index;
      if (sel) panel(frame, 6, y, W - 12, ROW_H - 1, 'rose', 'deep', 0.9);
      add(drawText(this, 12, y + 3, fit(safeText(m.title), 150), { color: sel ? 'foam' : 'dim' }));
      add(drawText(this, 166, y + 3, fit(safeText(m.artist), 90), { color: sel ? 'rose' : 'dim' }));
      const b = bests[i];
      for (let s = 0; s < 3; s++) star(frame, W - 46 + s * 10, y + 2, 1, b && s < b.stars ? 'amber' : 'dim', b && s < b.stars ? 1 : 0.4);
      const zone = add(this.add.zone(6, y, W - 12, ROW_H - 1).setOrigin(0, 0).setInteractive({ useHandCursor: true }));
      zone.on('pointerdown', () => {
        if (this.mode !== 'list') return;
        if (this.index === i) this.enter();
        else {
          this.index = i;
          this.render();
        }
      });
    }

    // Detail of the selected song.
    const m = this.items[this.index];
    this.heat = [];
    const detailY = LIST_Y + ROWS * ROW_H + 6;
    if (m) {
      const track = suggestTrackOf(m, inst);
      this.heat = track ? heatOf(mastery, m, track.index, now) : [];
      const names = m.tracks.filter((t) => t.playable).map((t) => safeText(t.name));
      add(drawText(this, 8, detailY, fit(`${m.bars} compases · ${mmss(m.seconds)} · pistas: ${names.join(', ') || 'ninguna'}`, W - 16), { color: 'foam' }));
      const best = bests[this.index];
      add(drawText(this, 8, detailY + 11, 'MAPA DE SECCIONES', { color: 'dim' }));
      const g = add(this.add.graphics());
      const n = Math.min(this.heat.length, 22);
      this.heat.slice(0, n).forEach((h, k) => {
        const x = 8 + k * 12;
        const c = h.strength === null ? 'dim' : h.strength >= 0.7 ? 'lime' : h.strength >= 0.4 ? 'amber' : 'magenta';
        g.fillStyle(paletteInt(c), h.strength === null ? 0.35 : 1).fillRect(x, detailY + 21, 10, 7);
      });
      const weak = weakest(this.heat);
      add(drawText(this, W - 8, detailY + 11, best ? `mejor vuelta a ${Math.round(best.speed * 100)} %` : 'sin tocar', { color: best ? 'amber' : 'dim', align: 'right' }));
      if (weak) add(drawText(this, 8 + n * 12 + 2, detailY + 21, fit(`flojo: ${safeText(weak.name)}`, W - 24 - n * 12), { color: 'magenta' }));
    }

    const msgY = H - 24;
    if (this.message) {
      const lines = wrapText(this.message, 50);
      lines.slice(0, 2).forEach((l, k) => add(drawText(this, W / 2, msgY - (lines.length > 1 ? 4 : 0) + k * 9, l, { color: this.messageColor, align: 'center' })));
    }
    add(drawText(this, W / 2, H - 10, this.mode === 'confirm' ? 'Enter borrar  Esc cancelar' : '↑↓ elegir  Enter tocar  A añadir  Supr borrar', { color: 'dim', align: 'center' }));

    hooks.songs = {
      mode: this.mode,
      items: this.items.map((s, i) => ({ id: s.id, title: s.title, artist: s.artist, tracks: s.tracks.filter((t) => t.playable).map((t) => t.name), best: bests[i] })),
      selected: m?.id ?? null,
      message: this.message,
      heat: this.heat.map((h) => h.strength),
    };
  }
}
