import Phaser from 'phaser';
import { measureText } from '../art/font';
import { drawText, placeText } from '../art/text';
import { cardIdOf } from '../course/cards';
import { courseFor } from '../course/data';
import { load } from '../course/service';
import { COURSE_DONE, type CourseState, type ModuleStatus, type StepStatus } from '../course/progress';
import type { BossStep, PlayStep } from '../course/types';
import { addBackground, enterScene, profileStore, W } from '../engine/kit';
import { hooks } from '../engine/hooks';
import { scrollTop, windowLabel } from '../engine/listWindow';
import { GAMES } from '../game/registry';
import { panel } from '../game/ui';
import { paletteInt, type PaletteKey } from '../ui/palette';
import { fit } from './flow';
import { lockText } from '../course/lock';
import { nextOffer, startDailyReview, startOffer, startStep } from './courseNav';

const ROW_Y = 24;
const ROW_H = 17;
const NAME_X = 16;
const STEP_X = 84;
const STEP_W = 56;
const STEP_GAP = 2;
/** Rows of 17 px that fit between the title and the info lines: the list scrolls when there are more modules. */
const VISIBLE_ROWS = 6;

const CHECK = ['......#', '.....#.', '#...#..', '.#.#...', '..#....'];

/** The course screen: every module with its four steps (two pages: the basic course and the advanced round, key A), what is locked and the next recommended step. */
export class CourseScene extends Phaser.Scene {
  private state!: CourseState;
  private row = 0;
  private col = 0;
  private top = 0;
  /** Which page of the course is on screen: the basic modules or the advanced round (levels 6-10). */
  private tier: 'basic' | 'advanced' = 'basic';
  private tierText!: Phaser.GameObjects.BitmapText;
  private countText!: Phaser.GameObjects.BitmapText;
  private rowsG!: Phaser.GameObjects.Graphics;
  private rowObjs: Phaser.GameObjects.GameObject[] = [];
  private more!: Phaser.GameObjects.BitmapText;
  private frame!: Phaser.GameObjects.Graphics;
  private info: Phaser.GameObjects.BitmapText[] = [];
  private busy = false;

  constructor() {
    super('course');
  }

  create(): void {
    enterScene(this, 'course');
    addBackground(this);
    this.busy = false;
    this.info = [];
    this.rowObjs = [];
    this.top = 0;
    this.tier = 'basic';
    void load(profileStore(this)).then((l) => {
      if (!this.scene.isActive()) return;
      this.state = l.state;
      this.build();
    });
  }

  private build(): void {
    const inst = profileStore(this).profile.instrument ?? 'guitar';
    drawText(this, W / 2, 6, 'CURSO', { scale: 2, color: 'magenta', align: 'center' });
    drawText(this, 8, 8, courseFor(inst).family === 'guitar' ? 'Guitarra' : 'Bajo', { color: 'cyan' });
    this.countText = drawText(this, W - 8, 8, '', { color: 'foam', align: 'right' });
    this.tierText = drawText(this, 8, 17, '', { color: 'cyan' });

    this.rowsG = this.add.graphics();
    this.more = drawText(this, W - 8, 17, '', { color: 'dim', align: 'right' });
    this.frame = this.add.graphics();
    for (let i = 0; i < 3; i++) this.info.push(drawText(this, 8, 130 + i * 12, '', { color: 'foam' }));
    drawText(this, W / 2, 162, '↑↓←→ elegir  Enter jugar  N siguiente paso', { color: 'dim', align: 'center' });
    drawText(this, W / 2, 171, 'A básico/avanzado  I tarjeta  R repaso  Esc salón', { color: 'dim', align: 'center' });

    const kb = this.input.keyboard!;
    kb.on('keydown-UP', () => this.move(-1, 0));
    kb.on('keydown-DOWN', () => this.move(1, 0));
    kb.on('keydown-LEFT', () => this.move(0, -1));
    kb.on('keydown-RIGHT', () => this.move(0, 1));
    kb.on('keydown-ENTER', () => this.activate());
    kb.on('keydown-SPACE', () => this.activate());
    kb.on('keydown-N', () => this.goNext());
    kb.on('keydown-R', () => void this.review());
    kb.on('keydown-I', () => this.showCard());
    kb.on('keydown-A', () => this.setTier(this.tier === 'basic' ? 'advanced' : 'basic'));
    kb.on('keydown-C', () => this.courseDone('songs'));
    kb.on('keydown-T', () => this.courseDone('turbo'));
    kb.on('keydown-ESC', () => this.scene.start('hub'));
    // Start on the recommended step.
    const next = this.state.next;
    if (next && this.state.advanced.some((m) => m.module.id === next.moduleId)) this.tier = 'advanced';
    const list = this.list();
    if (next) {
      this.row = Math.max(0, list.findIndex((m) => m.module.id === next.moduleId));
      this.col = Math.max(0, list[this.row].steps.findIndex((s) => s.id === next.stepId));
    } else this.row = Math.max(1, list.length - 1);
    this.top = scrollTop(0, this.row, list.length, VISIBLE_ROWS);
    this.header();
    this.drawRows();
    this.refresh();
    const hookOf = (m: ModuleStatus) => ({ id: m.module.id, unlocked: m.unlocked, complete: m.complete, reason: m.reason, steps: m.steps.map((s) => ({ id: s.id, done: s.done, open: s.open })) });
    hooks.course = {
      modules: this.state.modules.map(hookOf),
      advanced: this.state.advanced.map(hookOf),
      tier: this.tier,
      unlocked: this.state.unlocked,
      next: next ? `${next.moduleId}:${next.stepId}` : null,
      dailyPending: this.state.daily.pending,
      lit: [],
      due: [],
    };
  }

  /** The modules of the page on screen. */
  private list(): ModuleStatus[] {
    return this.tier === 'basic' ? this.state.modules : this.state.advanced;
  }

  /** Title line of the page: which one it is, how many modules are complete and how to change page. */
  private header(): void {
    const list = this.list();
    placeText(this.countText, W - 8, 8, `${list.filter((m) => m.complete).length}/${list.length} módulos`, { color: 'foam', align: 'right' });
    placeText(this.tierText, 8, 17, this.tier === 'basic' ? 'Básico' : 'AVANZADO 6-10', { color: this.tier === 'basic' ? 'cyan' : 'gold' });
  }

  private setTier(tier: 'basic' | 'advanced'): void {
    if (tier === this.tier || this.busy) return;
    this.tier = tier;
    const next = this.state.next;
    const list = this.list();
    // Land on the recommended step when it is on this page, else on the first row.
    const at = next ? list.findIndex((m) => m.module.id === next.moduleId) : -1;
    this.row = at >= 0 ? at : 0;
    this.col = at >= 0 ? Math.max(0, list[at].steps.findIndex((x) => x.id === next!.stepId)) : 0;
    this.top = scrollTop(0, this.row, list.length, VISIBLE_ROWS);
    this.header();
    this.drawRows();
    this.refresh();
    if (hooks.course) hooks.course = { ...hooks.course, tier };
  }

  /** The visible window of modules (one row each, with its steps and click zone), redrawn when the window moves. */
  private drawRows(): void {
    this.rowObjs.forEach((o) => o.destroy());
    this.rowObjs = [];
    const g = this.rowsG;
    g.clear();
    const list = this.list();
    const last = Math.min(list.length, this.top + VISIBLE_ROWS);
    for (let r = this.top; r < last; r++) {
      const ms = list[r];
      const y = ROW_Y + (r - this.top) * ROW_H;
      const color: PaletteKey = ms.unlocked ? ms.module.accent : 'dim';
      if (ms.complete) this.check(g, 6, y + 4, 'lime');
      else if (!ms.unlocked) this.rowObjs.push(this.add.image(6, y + 3, 'lock').setOrigin(0, 0).setAlpha(0.6));
      this.rowObjs.push(drawText(this, NAME_X, y + 4, ms.module.title, { color: ms.unlocked ? color : 'dim' }));
      ms.steps.forEach((st, c) => this.drawStep(g, ms, st, STEP_X + c * (STEP_W + STEP_GAP), y));
      this.rowObjs.push(this.add.zone(0, y, W, ROW_H).setOrigin(0, 0).setInteractive({ useHandCursor: true }).on('pointerdown', (p: Phaser.Input.Pointer) => {
        this.row = r;
        this.col = Math.max(0, Math.min(ms.steps.length - 1, Math.floor((p.x - STEP_X) / (STEP_W + STEP_GAP))));
        this.refresh();
        this.activate();
      }));
    }
    placeText(this.more, W - 8, 17, windowLabel(this.top, list.length, VISIBLE_ROWS), { color: 'dim', align: 'right' });
  }

  private check(g: Phaser.GameObjects.Graphics, x: number, y: number, color: PaletteKey): void {
    g.fillStyle(paletteInt(color), 1);
    CHECK.forEach((row, j) => {
      for (let i = 0; i < row.length; i++) if (row[i] === '#') g.fillRect(x + i, y + j, 1, 1);
    });
  }

  private drawStep(g: Phaser.GameObjects.Graphics, ms: ModuleStatus, st: StepStatus, x: number, y: number): void {
    const border: PaletteKey = st.done ? 'lime' : st.open ? ms.module.accent : 'dim';
    panel(g, x, y + 1, STEP_W, ROW_H - 3, border, 'deep', st.open || st.done ? 0.85 : 0.5);
    this.rowObjs.push(drawText(this, x + STEP_W / 2, y + 4, st.label, { color: st.done ? 'lime' : st.open ? 'foam' : 'dim', align: 'center' }));
    if (!st.done && st.progress > 0) g.fillStyle(paletteInt(ms.module.accent), 1).fillRect(x + 2, y + ROW_H - 4, Math.round((STEP_W - 4) * st.progress), 1);
  }

  private move(dr: number, dc: number): void {
    const list = this.list();
    const rows = list.length;
    this.row = (this.row + dr + rows) % rows;
    const cols = list[this.row].steps.length;
    this.col = Math.max(0, Math.min(cols - 1, this.col + dc));
    this.refresh();
  }

  private describe(ms: ModuleStatus, st: StepStatus): string {
    const def = ms.module.steps.find((s) => s.id === st.id)!;
    if (def.kind === 'tool') return def.id === 'tuner' ? 'Afina cada cuerda con la aguja de cents.' : 'Mide la latencia de tu equipo con unos clics.';
    if (def.kind === 'learn' || def.kind === 'practice') {
      const p = def as PlayStep;
      const g = GAMES[p.game];
      const levels = p.goals.map((x) => x.level);
      const stars = p.goals[0].minStars;
      const lastStars = p.goals[p.goals.length - 1].minStars;
      const where = levels.length > 1 ? `niveles ${levels[0]}-${levels[levels.length - 1]}` : `nivel ${levels[0]}`;
      const need = (stars > 1 ? `${stars} estrellas` : '1 estrella') + (lastStars > stars ? ` (el ${levels[levels.length - 1]}, ${lastStars})` : '');
      const opens = def.kind === 'practice' ? this.opensText(ms) : '';
      return `${g.title}: ${where} con ${need}.${opens}`;
    }
    if (def.kind === 'review') return `Mezcla ${def.rounds} rondas de este módulo y los anteriores.`;
    const b = def as BossStep;
    return `${b.title}: ${b.phases.length} fases seguidas, media de ${b.passStars} estrellas.`;
  }

  private opensText(ms: ModuleStatus): string {
    if (ms.module.tier === 'advanced') return '';
    const i = this.state.modules.indexOf(ms);
    const opens = this.state.modules.slice(i + 1).filter((m) => m.module.requires.includes(ms.module.id));
    return opens.length ? ` Abre ${opens.map((m) => m.module.title).join(' y ')}.` : '';
  }

  private lockedReason(ms: ModuleStatus, st: StepStatus): string {
    return lockText(this.state, ms, st.id) ?? 'Bloqueado.';
  }

  private refresh(): void {
    const ms = this.list()[this.row];
    const st = ms.steps[this.col];
    hooks.selected = `${ms.module.id}:${st.id}`;
    const top = scrollTop(this.top, this.row, this.list().length, VISIBLE_ROWS);
    if (top !== this.top) {
      this.top = top;
      this.drawRows();
    }
    const x = STEP_X + this.col * (STEP_W + STEP_GAP);
    const y = ROW_Y + (this.row - this.top) * ROW_H;
    this.frame.clear();
    this.frame.lineStyle(1, paletteInt(st.open ? 'cyan' : 'dim'), 1).strokeRect(x - 1.5, y - 0.5, STEP_W + 3, ROW_H - 1);
    this.frame.lineStyle(1, paletteInt('dim'), 0.6).strokeRect(2.5, y + 0.5, NAME_X + 64, ROW_H - 2);
    let head = `${ms.module.title}: ${ms.module.blurb}`;
    let text = st.open ? this.describe(ms, st) : this.lockedReason(ms, st);
    // A closed module names what opens it and does not fit in one line: the goal in parentheses goes up to the first line.
    const paren = text.indexOf(' (');
    if (!st.open && measureText(text) > W - 16 && paren > 0) {
      head = `Meta: ${text.slice(paren + 2, text.lastIndexOf(")"))}.`;
      text = `${text.slice(0, paren)}.`;
    }
    placeText(this.info[0], 8, 130, fit(head, W - 16), { color: ms.module.accent });
    placeText(this.info[1], 8, 142, fit(text, W - 16), { color: st.open ? 'foam' : 'amber' });
    const offer = nextOffer(this.state);
    const next = offer?.step ?? null;
    const lvl = !offer?.daily && next?.level ? ` · nivel ${next.level}` : '';
    placeText(this.info[2], 8, 154, offer ? fit(`Siguiente paso: ${offer.label}${lvl}${offer.daily ? ' (N)' : ''}`, W - 16) : COURSE_DONE, { color: offer?.daily ? 'lime' : offer ? 'cyan' : 'lime' });
  }

  private activate(): void {
    if (this.busy) return;
    const ms = this.list()[this.row];
    const st = ms.steps[this.col];
    if (!st.open) {
      this.cameras.main.shake(100, 0.004);
      return;
    }
    this.busy = true;
    void startStep(this, ms.module.id, st.id).then((err) => {
      if (err) {
        this.busy = false;
        placeText(this.info[1], 8, 142, fit(err, W - 16), { color: 'magenta' });
      }
    });
  }

  private goNext(): void {
    if (!nextOffer(this.state) || this.busy) return;
    this.busy = true;
    void startOffer(this, this.state).then((err) => {
      if (err) {
        this.busy = false;
        placeText(this.info[1], 8, 142, fit(err, W - 16), { color: 'magenta' });
      }
    });
  }

  /** The explanation card of the selected module (also the Preparación card on its row). */
  private showCard(): void {
    if (this.busy) return;
    this.busy = true;
    this.scene.start('card', { ids: [cardIdOf(this.list()[this.row].module)], then: { kind: 'scene', key: 'course' } });
  }

  /** Once the whole course is done, C goes to Canciones and T to Turbo (what the last line of the screen says). */
  private courseDone(scene: 'songs' | 'turbo'): void {
    if (this.busy || this.state.next) return;
    this.busy = true;
    this.scene.start(scene);
  }

  private async review(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const ok = await startDailyReview(this);
    if (!ok && this.scene.isActive()) {
      this.busy = false;
      placeText(this.info[1], 8, 142, 'No hay nada que repasar hoy.', { color: 'amber' });
    }
  }
}
