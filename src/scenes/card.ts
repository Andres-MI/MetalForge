import Phaser from 'phaser';
import { drawText } from '../art/text';
import { cardById, resolveCard, type Family } from '../course/cards';
import { courseFor } from '../course/data';
import { recordCards } from '../course/service';
import { addBackground, enterScene, H, profileStore, W } from '../engine/kit';
import { hooks } from '../engine/hooks';
import { INSTRUMENTS } from '../model/instrument';
import { panel } from '../game/ui';
import type { PaletteKey } from '../ui/palette';
import { drawCardArt } from './cardArt';

/** Where to go when the last card is closed: a step of the course (started as usual) or any scene. */
export type CardThen = { kind: 'step'; moduleId: string; stepId: string } | { kind: 'scene'; key: string; data?: object };

export interface CardData {
  /** Cards to show, one after the other (the Preparación card first when the course is new). */
  ids: string[];
  then: CardThen;
}

const BODY_Y = 30;
const LINE_H = 10;
const TEXT_X = 12;

/**
 * Explanation card (src/course/cards.ts): a few pages of short text, with a small drawing on the Preparación pages. Enter or → turns the page,
 * ← goes back, Esc skips the card. Showing a card marks it as seen (so a first visit shows it once). I on the course screen shows it again.
 */
export class CardScene extends Phaser.Scene {
  private data0!: CardData;
  private index = 0;
  private page = 0;
  private objs: Phaser.GameObjects.GameObject[] = [];
  private art: { destroy(): void }[] = [];
  private family: Family = 'guitar';
  private strings = 6;
  private busy = false;

  constructor() {
    super('card');
  }

  create(data: CardData): void {
    enterScene(this, 'card');
    addBackground(this);
    this.data0 = data;
    this.index = 0;
    this.busy = false;
    this.objs = [];
    this.art = [];
    const inst = profileStore(this).profile.instrument ?? 'guitar';
    this.family = courseFor(inst).family;
    this.strings = INSTRUMENTS[inst].openStrings.length;
    const kb = this.input.keyboard!;
    kb.on('keydown-ENTER', () => this.turn(1));
    kb.on('keydown-SPACE', () => this.turn(1));
    kb.on('keydown-RIGHT', () => this.turn(1));
    kb.on('keydown-LEFT', () => this.turn(-1));
    kb.on('keydown-ESC', () => this.close());
    this.input.on('pointerdown', () => this.turn(1));
    this.show(0);
  }

  private card() {
    return cardById(this.data0.ids[this.index]);
  }

  private accentOf(id: string): PaletteKey {
    const course = courseFor(profileStore(this).profile.instrument ?? 'guitar');
    return [...course.modules, ...course.advanced].find((m) => m.id === id)?.accent ?? 'magenta';
  }

  private show(page: number): void {
    const card = this.card();
    if (!card) {
      void this.finish();
      return;
    }
    const resolved = resolveCard(card, this.family);
    this.page = Math.max(0, Math.min(resolved.pages.length - 1, page));
    this.objs.forEach((o) => o.destroy());
    this.art.forEach((a) => a.destroy());
    this.objs = [];
    this.art = [];
    const accent = this.accentOf(card.id);
    const p = resolved.pages[this.page];
    const g = this.add.graphics();
    panel(g, 4, 4, W - 8, H - 18, accent, 'abyss', 0.8);
    this.objs.push(g);
    this.objs.push(drawText(this, TEXT_X, 9, resolved.title.toUpperCase(), { scale: 2, color: accent }));
    this.objs.push(drawText(this, W - 12, 12, `${this.page + 1}/${resolved.pages.length}`, { color: 'dim', align: 'right' }));
    p.lines.forEach((l, i) => {
      if (l.kind === 'gap') return;
      this.objs.push(drawText(this, TEXT_X, BODY_Y + i * LINE_H, l.text, { color: l.kind === 'head' ? accent : 'foam' }));
    });
    if (p.art) this.art = drawCardArt(this, p.art, this.family, this.strings);
    const last = this.page === resolved.pages.length - 1;
    const lastCard = this.index === this.data0.ids.length - 1;
    const hint = last ? (lastCard ? 'Enter seguir  ← atrás  Esc saltar' : 'Enter siguiente tarjeta  ← atrás  Esc saltar') : 'Enter página siguiente  ← atrás  Esc saltar';
    this.objs.push(drawText(this, W / 2, H - 9, hint, { color: 'dim', align: 'center' }));
    hooks.card = { id: card.id, page: this.page, pages: resolved.pages.length, ids: this.data0.ids, index: this.index };
    hooks.selected = card.id;
    if (this.page === 0) void recordCards(profileStore(this), [card.id]);
  }

  private turn(dir: number): void {
    if (this.busy) return;
    const card = this.card();
    if (!card) return;
    if (dir < 0) {
      if (this.page > 0) this.show(this.page - 1);
      return;
    }
    if (this.page < card.pages.length - 1) this.show(this.page + 1);
    else this.close();
  }

  /** Closes the current card: the next one, or the destination. */
  private close(): void {
    if (this.busy) return;
    if (this.index < this.data0.ids.length - 1) {
      this.index++;
      this.show(0);
    } else void this.finish();
  }

  private async finish(): Promise<void> {
    this.busy = true;
    hooks.card = null;
    const then = this.data0.then;
    if (then.kind === 'scene') {
      this.scene.start(then.key, then.data ?? {});
      return;
    }
    const { startStep } = await import('./courseNav');
    const err = await startStep(this, then.moduleId, then.stepId, true);
    if (err) this.scene.start('course');
  }
}
