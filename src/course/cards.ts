/**
 * Explanation cards of the course: short pages shown the first time a module is entered (and on demand with I on the course screen).
 * Pure data and pure rules (no Phaser): the scene `card` (src/scenes/card.ts) draws them and tests/cards.test.ts checks them.
 *
 * What a card says (docs/DISENO.md, "Tarjetas de explicación"):
 *  - what the module teaches and how its steps are played (Aprender without clock or punishment, Practicar as an arcade);
 *  - ONE physical tip the detector cannot check (posture, how to hold the pick, fingers of the plucking hand on a bass, muting, a relaxed hand);
 *  - the "Preparación" card (id `prep`) opens the course: how to hold the instrument, how to read the chord box and the tablature of
 *    the game (with a small drawing) and what a bar and its beats are.
 * Texts are written for the instrument family: a `Per` is a plain string or `{ guitar, bass }` (the two basses share the text). Everything fits 320x180 with the
 * 5x7 font: `CARD_CHARS` per line (`ART_CHARS` when the page has a drawing on the right) and `CARD_LINES` lines per page, and a page that does not
 * fit fails the test instead of being cut on screen.
 *
 * Advanced cards (ids `<module>-adv`) belong to the second round of the course (src/course/advanced.ts) and say what levels 6-10 add.
 *
 * Which card is due: `pendingCards` (first time in a module, never the cards of a module the player has already played) and the
 * seen ones live in `course.cards` of the progress blob (src/course/blob.ts).
 */
import { GAMES } from '../game/registry';
import { wrapText } from '../art/font';
import { readCourse, readLevels } from './blob';
import type { CourseModule } from './types';

export type Family = 'guitar' | 'bass';
export type Per = string | { guitar: string; bass: string };

/** Mini drawings of the Preparación card (src/scenes/cardArt.ts). */
export type CardArt = 'chordbox' | 'tab' | 'rhythm';

export interface CardSection {
  head?: string;
  text: Per;
}
export interface CardPage {
  sections: CardSection[];
  art?: CardArt;
}
export interface Card {
  id: string;
  title: Per;
  pages: CardPage[];
}

/** Characters per line (a 296 px wide column) and per line next to a drawing (the left 172 px). */
export const CARD_CHARS = 48;
export const ART_CHARS = 28;
/** Lines per page: the title takes the top of the screen and the key hints the bottom. */
export const CARD_LINES = 12;

const pick = (t: Per, family: Family): string => (typeof t === 'string' ? t : t[family]);
const sec = (head: string, text: Per): CardSection => ({ head, text });
const page = (sections: CardSection[], art?: CardArt): CardPage => ({ sections, art });

export const PREP_CARD: Card = {
  id: 'prep',
  title: 'Preparación',
  pages: [
    page([
      sec('SUJETAR EL INSTRUMENTO', {
        guitar:
          'Siéntate recto, con la guitarra sobre la pierna o con correa. El pulgar del mástil va detrás, a media altura, sin apretar. Pisa con la yema, cerca del traste y con el dedo curvado. Muñeca recta, hombro suelto. La púa se coge entre el pulgar y el índice, con solo la punta fuera.',
        bass:
          'Siéntate recto o usa correa: el bajo pesa y no debe tirar del hombro. Mano del mástil: pulgar detrás, dedos curvados, yema cerca del traste. Mano que pulsa: índice y corazón, alternados, con el pulgar apoyado en la pastilla. El de 5 cuerdas lleva la Si grave debajo de la Mi.',
      }),
    ]),
    page(
      [
        sec('EL DIAGRAMA DE ACORDE', {
          guitar: 'Es el mástil visto de frente: cada línea es una cuerda (la grave, a la izquierda) y cada fila un traste. Los puntos son los dedos: 1 índice, 2 corazón, 3 anular. O = al aire, X = no la toques.',
          bass: 'El bajo no toca acordes: toca la raíz, la quinta y la octava. La raíz va en la cuerda grave y la quinta y la octava dos trastes más arriba, en las dos cuerdas siguientes. O = al aire.',
        }),
      ],
      'chordbox',
    ),
    page(
      [
        sec('LA TABLATURA', 'Cada línea es una cuerda: la de abajo, la más grave. El número es el traste que pisas y 0 es la cuerda al aire. Se lee de izquierda a derecha, como un texto. Canciones la usa.'),
      ],
      'tab',
    ),
    page(
      [
        sec('COMPÁS Y PULSOS', 'Un compás de 4/4 son cuatro pulsos: 1 2 3 4. Una negra dura un pulso. Dos corcheas caben en un pulso: una en el golpe y otra en el y. Un silencio es un pulso que cuentas sin tocar.'),
      ],
      'rhythm',
    ),
    page([
      sec('CÓMO VA EL CURSO', 'Cada módulo tiene cuatro pasos: Aprender (sin reloj ni castigo), Practicar (un arcade con estrellas), Repasar (mezcla con lo anterior) y Jefe (varias fases seguidas). Dos estrellas abren lo siguiente.'),
      sec('ANTES DE EMPEZAR', 'Afina (Preparación) y calibra la latencia. En la pantalla del curso, I vuelve a mostrar la tarjeta de cada módulo.'),
    ]),
  ],
};

const MODULE_CARDS: Card[] = [
  {
    id: 'rhythm',
    title: 'Ritmo',
    pages: [
      page([
        sec('QUÉ APRENDES', 'A tocar justo en el golpe: negras, silencios, corcheas y síncopas. La nota da igual; lo que cuenta es el momento.'),
        sec('CÓMO SE JUEGA', {
          guitar: 'Aprender (Pulso): un patrón recorre la pantalla y tocas en cada golpe, sin castigo. Practicar (Salto): un personaje corre y salta si tocas a tiempo; si fallas, vuelve más despacio.',
          bass: 'Aprender (Pulso): un patrón recorre la pantalla y tocas en cada golpe, sin castigo. Practicar (Salto): un personaje corre y salta si tocas a tiempo. En el bajo el listón es un nivel más alto: el ritmo es tu oficio.',
        }),
      ]),
      page([
        sec('CONSEJO FÍSICO', {
          guitar: 'Cuenta 1-2-3-4 en voz alta y marca el pulso con el pie. Toca relajado: apretar no suena más fuerte, solo cansa. Apaga con la palma las cuerdas que no tocas para que no suenen solas. El juego no puede ver nada de esto.',
          bass: 'Pulsa con dos dedos alternos (índice, corazón, índice...) aunque toques la misma nota: así la mano aguanta corcheas sin cansarse. Apoya el pulgar en la pastilla y apaga las cuerdas que no tocas con los dedos libres. El juego no lo puede comprobar.',
        }),
      ]),
    ],
  },
  {
    id: 'frets',
    title: 'Trastes',
    pages: [
      page([
        sec('QUÉ APRENDES', 'A encontrar cada traste de una cuerda sin mirar el mástil: del 0 al 12 y, al final, saltando entre dos cuerdas.'),
        sec('CÓMO SE JUEGA', 'Aprender (Luciérnagas): se enciende un traste y lo tocas, sin prisa. Practicar (Ninja): los enemigos aparecen en un traste y lo tocas antes de que te alcancen.'),
      ]),
      page([
        sec('CONSEJO FÍSICO', {
          guitar: 'Pisa con la yema, pegado al traste por el lado de la caja (no encima ni lejos): suena limpio con poca fuerza. Un dedo por traste en cada posición y los dedos curvados, sin tocar la cuerda de al lado.',
          bass: 'En el bajo los trastes están más separados: estira la mano y usa un dedo por traste. Pisa pegado al traste y con poca fuerza. Con el dedo libre o el pulgar apaga la cuerda de arriba para que no zumbe.',
        }),
      ]),
    ],
  },
  {
    id: 'fretboard',
    title: 'Mástil',
    pages: [
      page([
        sec('QUÉ APRENDES', 'El nombre de la nota de cada traste: naturales, sostenidos, bemoles y la octava exacta. Es el mapa del mástil.'),
        sec('CÓMO SE JUEGA', 'Aprender (Cartógrafo): te pide una nota en una cuerda y al acertar se revela la casilla del mapa. Practicar (Código): las notas caen con su nombre y las tocas en orden.'),
      ]),
      page([
        sec('CONSEJO', {
          guitar: 'Di el nombre en voz alta mientras tocas: Mi, La, Re, Sol, Si, Mi son las cuerdas al aire. Los puntos del mástil (3, 5, 7, 9 y 12) te sirven de referencia: de uno a otro hay dos trastes de diferencia. El traste 12 repite la cuerda al aire una octava más alta.',
          bass: 'Di el nombre en voz alta mientras tocas: Mi, La, Re, Sol son las cuerdas al aire (en la de 5, Si debajo). Los puntos del mástil (3, 5, 7, 9 y 12) te sirven de referencia. El traste 12 repite la cuerda al aire una octava más alta.',
        }),
      ]),
    ],
  },
  {
    id: 'strings',
    title: 'Cuerdas',
    pages: [
      page([
        sec('QUÉ APRENDES', 'A cambiar y saltar de cuerda sin mirar la mano que pulsa, también alternando y a tempo.'),
        sec('CÓMO SE JUEGA', 'Aprender (Telar): se ilumina un patrón de hilos (cuerdas) y lo tocas en orden. Practicar (Portero): cada cuerda es una altura de la portería y tienes que parar los tiros.'),
      ]),
      page([
        sec('CONSEJO FÍSICO', {
          guitar: 'Apoya el borde de la mano que pulsa en el puente o cerca de él, sin clavarla. Usa púa alterna: abajo, arriba, abajo, arriba, también en las cuerdas al aire. Es lo que te dejará ir deprisa más adelante.',
          bass: 'Alterna índice y corazón también al cambiar de cuerda. Descansa el pulgar en la pastilla y, al subir a una cuerda aguda, apóyalo en la que tienes debajo: así no suenan las demás. Mira poco la mano.',
        }),
      ]),
    ],
  },
  {
    id: 'chords',
    title: 'Acordes',
    pages: [
      page([
        sec('QUÉ APRENDES', {
          guitar: 'Los acordes abiertos (Mi menor, La menor, Mi, La, Re, Sol, Do) limpios, uno a uno y luego cambiando de uno a otro.',
          bass: 'La raíz, la quinta y la octava de cada acorde con una sola forma de la mano (1-5-8), y los cambios de raíz.',
        }),
        sec('CÓMO SE JUEGA', {
          guitar: 'Aprender (Forja): formas el acorde y rasgueas hasta que suena limpio. Practicar (Hechicero): cada enemigo cae con la runa de un acorde; un acorde limpio es golpe crítico.',
          bass: 'Aprender (Forja): tocas raíz, quinta y octava en orden. Practicar (Hechicero): cada enemigo lleva la runa de un acorde y lo vences con sus notas, limpias.',
        }),
      ]),
      page([
        sec('CONSEJO FÍSICO', {
          guitar: 'Pon todos los dedos a la vez, no uno a uno, y pisa con la punta bien curvada para no tapar la cuerda vecina. Rasguea y escucha cuerda a cuerda: la que suena apagada casi siempre la roza un dedo. Descansa si duele: los callos tardan semanas.',
          bass: 'Mantén la forma con la mano quieta: la raíz con el índice, la quinta y la octava con el anular y el meñique. Pulsa con dedos alternos y apaga con la mano del mástil las cuerdas que no tocas.',
        }),
      ]),
    ],
  },
  {
    id: 'scales',
    title: 'Escalas',
    pages: [
      page([
        sec('QUÉ APRENDES', 'La pentatónica menor y la escala mayor en una posición del mástil, y a moverte dentro de ellas.'),
        sec('CÓMO SE JUEGA', 'Aprender (Escalada): subes una pared tocando la escala en orden, y luego improvisas dentro de ella. Practicar (Torre): cada nota es un salto al piso siguiente y el agua sube.'),
      ]),
      page([
        sec('CONSEJO FÍSICO', {
          guitar: 'Un dedo por traste dentro de la posición: índice, corazón, anular y meñique, sin cambiar de dedo a mitad. Púa alterna (abajo, arriba) y despacio con metrónomo: sube el tempo solo cuando salga limpio.',
          bass: 'Dos dedos alternos en la mano que pulsa y un dedo por traste en la mano del mástil. Empieza despacio con metrónomo y sube el tempo solo cuando salga limpio. Sube y baja con la misma digitación.',
        }),
      ]),
    ],
  },
  {
    id: 'strumming',
    title: 'Rasgueo',
    pages: [
      page([
        sec('QUÉ APRENDES', {
          guitar: 'A rasguear los acordes que ya sabes con un patrón, a tiempo: negras, corcheas, silencios y cambios de acorde.',
          bass: 'A tocar una línea de raíz, quinta y octava sobre un bombo, golpe a golpe y a tiempo.',
        }),
        sec('CÓMO SE JUEGA', {
          guitar: 'Aprender (Compás): el patrón corre como flechas hacia la línea y cada acorde se comprueba al primer golpe. Practicar (Concierto): el público se llena si tocas a tiempo y cambias limpio.',
          bass: 'Aprender (Compás): el patrón corre hacia la línea con el bombo en los tiempos 1 y 3. Practicar (Concierto): el público se llena si tocas encima del bombo. Usa auriculares: el bombo sale por el altavoz.',
        }),
      ]),
      page([
        sec('CONSEJO FÍSICO', {
          guitar: 'El brazo no para: baja en el pulso y sube en el y aunque no toques cuerda. Rasguea desde la muñeca suelta, no desde el codo. Las flechas son una guía para tu mano; el juego no oye si fue arriba o abajo.',
          bass: 'Deja que el bombo te lleve: la raíz cae con él. Dedos alternos y el pulgar apoyado. No aprietes el mástil entre notas: levanta un poco la presión para que la nota no se arrastre sobre la siguiente.',
        }),
      ]),
    ],
  },
  {
    id: 'techniques',
    title: 'Técnicas',
    pages: [
      page([
        sec('QUÉ APRENDES', {
          guitar: 'Slides, hammer-on, pull-off, ligados en serie y bends: pasar de una nota a otra sin volver a pulsar.',
          bass: 'Slides, hammer-on, pull-off, ligados en serie y bends cortos: pasar de una nota a otra sin volver a pulsar.',
        }),
        sec('CÓMO SE JUEGA', 'Aprender (Diana): ves la curva de tu tono y la llevas hasta la línea. Practicar (Cohete): una nave cruza una cueva y la altura de tu nota es la altura de la nave.'),
      ]),
      page([
        sec('CONSEJO FÍSICO', {
          guitar: 'Hammer-on: deja caer el dedo desde arriba, con fuerza y pegado al traste. Pull-off: al soltar, tira un poco de la cuerda hacia abajo para que suene. Slide: no levantes la presión mientras deslizas. Bend: empuja con tres dedos juntos, el anular con apoyo del índice y el corazón.',
          bass: 'Hammer-on: deja caer el dedo desde arriba, con fuerza y pegado al traste. Pull-off: al soltar, tira un poco de la cuerda hacia el suelo. Slide: no levantes la presión mientras deslizas. En el bajo los bends son cortos y cuestan: empuja con dos dedos.',
        }),
      ]),
    ],
  },
  {
    id: 'ear',
    title: 'Oído',
    pages: [
      page([
        sec('QUÉ APRENDES', 'A escuchar una frase corta y tocarla de memoria. La pista se va apagando: al final es solo de oído.'),
        sec('CÓMO SE JUEGA', 'Aprender (Eco): la medusa toca la frase y tú la repites; si fallas una nota, la oyes de nuevo desde ella. Practicar (Contraseña): cada guardián pita una melodía y la repites para abrir la puerta.'),
      ]),
      page([
        sec('CONSEJO', 'Tararea o canta la frase antes de tocarla: si la cantas, tu mano sabe adónde ir. Escucha cómo sube o baja la melodía antes de buscar las notas. H repite la frase si te pierdes. No toques mientras el juego suena: no cuenta.'),
      ]),
    ],
  },
];

const ADVANCED_CARDS: Card[] = [];

export const CARDS: Card[] = [PREP_CARD, ...MODULE_CARDS, ...ADVANCED_CARDS];

export function cardById(id: string): Card | undefined {
  return CARDS.find((c) => c.id === id);
}

/** A card with its text chosen for the instrument family and wrapped into lines. */
export interface ResolvedPage {
  /** Lines in order: a section head is drawn in colour, and an empty line separates sections. */
  lines: { text: string; kind: 'head' | 'body' | 'gap' }[];
  art?: CardArt;
}
export interface ResolvedCard {
  id: string;
  title: string;
  pages: ResolvedPage[];
}

export function resolveCard(card: Card, family: Family): ResolvedCard {
  return {
    id: card.id,
    title: pick(card.title, family),
    pages: card.pages.map((p) => {
      const width = p.art ? ART_CHARS : CARD_CHARS;
      const lines: ResolvedPage['lines'] = [];
      p.sections.forEach((s, i) => {
        if (i > 0) lines.push({ text: '', kind: 'gap' });
        if (s.head) lines.push({ text: s.head, kind: 'head' });
        for (const l of wrapText(pick(s.text, family), width)) lines.push({ text: l, kind: 'body' });
      });
      return { lines, art: p.art };
    }),
  };
}

// ---- which card is due ---------------------------------------------------------------------------------------

/** Ids of the cards the player has seen (`course.cards`). */
export function cardsSeen(blob: unknown): string[] {
  return readCourse(blob).cards ?? [];
}

/** Id of the card of a module: `prep` for the tools, else the module id (an advanced module carries its own `-adv` id). */
export function cardIdOf(mod: Pick<CourseModule, 'id' | 'skill'>): string {
  return mod.skill === null ? 'prep' : mod.id;
}

function playedSkill(blob: unknown, skill: CourseModule['skill']): boolean {
  return Object.keys(readLevels(blob)).some((k) => GAMES[k.split(':')[0]]?.skill === skill);
}

/**
 * The cards to show before entering a module, in order. The module's own card, the first time (never to a player who already played that skill in
 * a basic module: an old profile does not get lectured), preceded by the Preparación card when the course is brand new (nothing seen and nothing
 * played). Empty when nothing is due.
 */
export function pendingCards(blob: unknown, mod: Pick<CourseModule, 'id' | 'skill' | 'tier'>): string[] {
  const seen = new Set(cardsSeen(blob));
  const out: string[] = [];
  const own = cardIdOf(mod);
  const freshCourse = Object.keys(readLevels(blob)).length === 0;
  if (own !== 'prep' && freshCourse && !seen.has('prep')) out.push('prep');
  if (!seen.has(own) && cardById(own) && (mod.tier === 'advanced' || mod.skill === null || !playedSkill(blob, mod.skill))) out.push(own);
  return out;
}
