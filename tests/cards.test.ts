import { describe, expect, it } from 'vitest';
import { hasGlyph, measureText } from '../src/art/font';
import { ART_CHARS, CARD_CHARS, CARD_LINES, CARDS, cardById, cardIdOf, cardsSeen, pendingCards, resolveCard, type Family } from '../src/course/cards';
import { BASS_COURSE, GUITAR_COURSE } from '../src/course/data';
import { markCards, readCourse, writeLevel } from '../src/course/blob';

const FAMILIES: Family[] = ['guitar', 'bass'];
const NOW = 1_700_000_000_000;

describe('tarjetas de explicación: texto', () => {
  it('hay una tarjeta de Preparación y una por módulo con habilidad, en guitarra y en bajo', () => {
    expect(cardById('prep')).toBeDefined();
    for (const course of [GUITAR_COURSE, BASS_COURSE]) {
      for (const m of course.modules) expect(cardById(cardIdOf(m)), `${course.family} ${m.id}`).toBeDefined();
      for (const m of course.advanced) expect(cardById(cardIdOf(m)), `${course.family} ${m.id}`).toBeDefined();
    }
    expect(new Set(CARDS.map((c) => c.id)).size).toBe(CARDS.length);
  });

  for (const card of CARDS)
    for (const family of FAMILIES)
      it(`${card.id} (${family}): cada página cabe en 320x180, solo usa letras de la fuente y tiene sus secciones con título`, () => {
        const r = resolveCard(card, family);
        expect(r.title.length).toBeGreaterThan(0);
        expect(r.pages.length).toBeGreaterThanOrEqual(1);
        expect(r.pages.length).toBeLessThanOrEqual(5);
        for (const [i, p] of r.pages.entries()) {
          expect(p.lines.length, `${card.id} p${i + 1}: líneas`).toBeLessThanOrEqual(CARD_LINES);
          const maxPx = (p.art ? ART_CHARS : CARD_CHARS) * 6;
          for (const l of p.lines) {
            expect(measureText(l.text), `${card.id} p${i + 1}: «${l.text}»`).toBeLessThanOrEqual(maxPx);
            for (const ch of l.text) expect(hasGlyph(ch), `${card.id} p${i + 1}: carácter «${ch}»`).toBe(true);
          }
          expect(p.lines.some((l) => l.kind === 'head'), `${card.id} p${i + 1} lleva título de sección`).toBe(true);
          expect(p.lines.filter((l) => l.kind === 'body').length).toBeGreaterThan(0);
        }
        // The text column of a page without a drawing fits in the 296 px of the panel.
        expect(CARD_CHARS * 6).toBeLessThanOrEqual(296);
      });

  it('toda tarjeta de módulo dice qué se aprende, cómo se juega y un consejo físico (o de práctica)', () => {
    for (const card of CARDS.filter((c) => c.id !== 'prep'))
      for (const family of FAMILIES) {
        const heads = resolveCard(card, family).pages.flatMap((p) => p.lines.filter((l) => l.kind === 'head').map((l) => l.text));
        expect(heads.some((h) => /QUÉ/.test(h)), `${card.id} qué`).toBe(true);
        expect(heads.some((h) => /CÓMO/.test(h)), `${card.id} cómo`).toBe(true);
        expect(heads.some((h) => /CONSEJO/.test(h)), `${card.id} consejo`).toBe(true);
      }
  });

  it('el bajo tiene textos propios donde toca: dedos alternos, pulgar apoyado y apagado', () => {
    const text = (id: string, family: Family) => resolveCard(cardById(id)!, family).pages.flatMap((p) => p.lines.map((l) => l.text)).join(' ');
    expect(text('rhythm', 'bass')).toMatch(/alternos/);
    expect(text('rhythm', 'bass')).toMatch(/pulgar/);
    expect(text('rhythm', 'bass')).toMatch(/apaga/);
    expect(text('prep', 'bass')).toMatch(/Si grave/);
    expect(text('chords', 'bass')).toMatch(/raíz, la quinta y la octava/);
    expect(text('chords', 'guitar')).not.toMatch(/octava/);
    // The rock and metal tips of the guitar sit in the advanced cards of Acordes and Rasgueo.
    expect(text('chords-adv', 'guitar')).toMatch(/Cejilla/);
    expect(text('chords-adv', 'guitar')).toMatch(/potencia/);
    expect(text('strumming-adv', 'guitar')).toMatch(/Palm mute/);
    expect(text('strumming-adv', 'bass')).toMatch(/corcheas/);
    expect(text('strumming-adv', 'bass')).toMatch(/dedos alternos/);
    // No bass card tells the player about picks, barre chords or power chords of the guitar.
    for (const c of CARDS) expect(text(c.id, 'bass'), `${c.id} bajo`).not.toMatch(/cejilla|palm mute|acordes de potencia|púa alterna/i);
  });
});

describe('tarjetas de explicación: cuál toca', () => {
  const rhythm = GUITAR_COURSE.modules.find((m) => m.id === 'rhythm')!;
  const frets = GUITAR_COURSE.modules.find((m) => m.id === 'frets')!;
  const prep = GUITAR_COURSE.modules.find((m) => m.id === 'prep')!;

  it('con un perfil nuevo, el primer módulo enseña Preparación y luego su tarjeta; Preparación solo la suya', () => {
    expect(pendingCards({}, rhythm)).toEqual(['prep', 'rhythm']);
    expect(pendingCards({}, prep)).toEqual(['prep']);
    expect(pendingCards(undefined, frets)).toEqual(['prep', 'frets']);
  });

  it('una tarjeta vista no vuelve; lo guardado es opcional y un perfil viejo no lo trae', () => {
    expect(readCourse({}).cards).toBeUndefined();
    const b = markCards({}, ['prep', 'rhythm']);
    expect(cardsSeen(b)).toEqual(['prep', 'rhythm']);
    expect(pendingCards(b, rhythm)).toEqual([]);
    expect(pendingCards(b, frets)).toEqual(['frets']);
    expect(cardsSeen(markCards(b, ['rhythm', 'frets']))).toEqual(['prep', 'rhythm', 'frets']);
    // Garbage in the blob does not break anything.
    expect(cardsSeen({ course: { cards: [1, 'x', null, 'x'] } })).toEqual(['x']);
    expect(cardsSeen({ course: { cards: 'nope' } })).toEqual([]);
  });

  it('un perfil que ya jugó esa habilidad no recibe su tarjeta (se puede ver con I), ni la de Preparación', () => {
    const played = writeLevel({}, 'pulso', 1, 2, NOW);
    expect(pendingCards(played, rhythm)).toEqual([]);
    expect(pendingCards(played, frets)).toEqual(['frets']);
    expect(pendingCards(played, prep)).toEqual(['prep']);
  });

  it('las tarjetas del Avanzado salen una vez aunque la habilidad ya se haya jugado', () => {
    const adv = GUITAR_COURSE.advanced.find((m) => m.id === 'rhythm-adv')!;
    const played = writeLevel({}, 'pulso', 1, 2, NOW);
    expect(pendingCards(played, adv)).toEqual(['rhythm-adv']);
    expect(pendingCards(markCards(played, ['rhythm-adv']), adv)).toEqual([]);
  });
});
