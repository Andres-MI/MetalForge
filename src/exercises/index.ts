/** Exercise generators for the first batch of skills. Pure and deterministic: no browser APIs. */
import type { Exercise, SkillId } from '../model/exercise';
import type { InstrumentId } from '../model/instrument';
import { generateChords } from './chords';
import { generateEar } from './ear';
import type { GenerateOptions } from './common';
import { generateFretboard } from './fretboard';
import { generateFrets } from './frets';
import { generateRhythm } from './rhythm';
import { generateScales } from './scales';
import { generateStrings } from './strings';
import { generateStrumming } from './strumming';
import { generateTechniques } from './techniques';

export { MAX_LEVEL, type GenerateOptions } from './common';
export { generateChords, bassNotes, chordShape, CHORDS } from './chords';
export { generateEar, earZone, earHint, earNotes, earBpm, earPhrases, type EarOptions, type EarPhrase, type EarHint, type EarNote } from './ear';
export { generateFrets, fretsZone } from './frets';
export { generateFretboard, fretboardZone, fretboardAsk, fretboardMaxFret, fretboardAsksString, askedPositions, stringName, pcName, pcLetter, octaveOf, FRETBOARD_BPM, FRETBOARD_SPACING } from './fretboard';
export { generateRhythm, rhythmBpm } from './rhythm';
export { generateScales, scalesZone } from './scales';
export { generateStrings, stringsZone } from './strings';
export { generateStrumming } from './strumming';
export { generateTechniques, techniqueName, TECHNIQUES_BPM } from './techniques';

export const FIRST_BATCH: SkillId[] = ['rhythm', 'frets', 'strings', 'chords', 'scales', 'fretboard'];

export function generate(skill: SkillId, opts: GenerateOptions): Exercise {
  switch (skill) {
    case 'rhythm':
      return generateRhythm(opts);
    case 'frets':
      return generateFrets(opts);
    case 'strings':
      return generateStrings(opts);
    case 'chords':
      return generateChords(opts);
    case 'scales':
      return generateScales(opts);
    case 'fretboard':
      return generateFretboard(opts);
    case 'strumming':
      return generateStrumming(opts);
    case 'techniques':
      return generateTechniques(opts);
    case 'ear':
      return generateEar(opts);
    default:
      throw new Error(`Habilidad sin generador todavía: ${skill}`);
  }
}

const LEVELS: Partial<Record<SkillId, string[]>> = {
  rhythm: [
    'Negras', 'Negras y silencios', 'Corcheas seguidas', 'Negras, corcheas y silencios', 'Sincopa',
    'Semicorcheas', 'Corcheas con semicorcheas', 'Semicorcheas sincopadas', 'Tresillos', 'Mezcla densa',
  ],
  frets: [
    'Una cuerda, trastes 0-3', 'Trastes 0-5', 'Trastes 0-7', 'Trastes 0-9', 'Trastes 0-12',
    'Dos cuerdas, hasta el 4', 'Dos cuerdas, hasta el 7', 'Dos cuerdas, hasta el 12', 'Dos cuerdas con saltos grandes', 'Dos cuerdas no contiguas',
  ],
  strings: [
    'Cuerdas al aire contiguas', 'Saltando una cuerda', 'Saltos de cualquier distancia', 'Traste fijo', 'Al aire y con traste',
    'Púa alterna entre dos cuerdas', 'Púa alterna a tempo', 'Púa alterna por tres cuerdas', 'Púa alterna con saltos', 'Púa alterna en corcheas',
  ],
  chords: [
    'Mi menor y La menor', 'Mi y La', 'Re', 'Sol', 'Do',
    'Cambio entre dos acordes', 'Cambios entre acordes abiertos', 'Fa con cejilla', 'Acordes de potencia', 'Progresión a tempo',
  ],
  scales: [
    'Pentatónica menor, primera posición', 'Subir y bajar', 'Escala mayor', 'Terceras en la pentatónica', 'Terceras en la mayor',
    'Pentatónica, segunda posición', 'Pentatónica, otra posición', 'Mayor, posición del traste 7', 'Terceras en otra posición', 'Escala a tempo',
  ],
  fretboard: [
    'Naturales en la cuerda grave, trastes 0-5', 'Naturales hasta el traste 12', 'Y la segunda cuerda', 'Y la cuerda más aguda', 'Naturales en todas las cuerdas',
    'Cualquier octava, sin cuerda', 'Con sostenidos', 'Con bemoles', 'Octava exacta, en cualquier cuerda', 'Octava exacta a tempo',
  ],
  strumming: [
    'Negras con un acorde', 'Dos acordes, uno por compás', 'Corcheas seguidas', 'Abajo, abajo-arriba', 'Silencios en el patrón',
    'Cambio a mitad de compás', 'Más acordes abiertos', 'Síncopa', 'Semicorcheas sueltas', 'Progresión de cuatro acordes',
  ],
  techniques: [
    'Slide de dos trastes', 'Slide largo', 'Hammer-on', 'Pull-off', 'Ligados en serie',
    'Bend de medio tono', 'Bend de un tono', 'Bend y suelta', 'Mezcla de técnicas', 'Mezcla a tempo',
  ],
  ear: [
    'Dos notas: la tónica y otra', 'Tres notas, de grado en grado', 'Cuatro notas, de grado en grado', 'Saltos de tercera', 'Saltos de quinta y de octava',
    'Sin pista: solo de oído', 'Pentatónica completa, dos octavas', 'Escala mayor', 'Frases más largas', 'Frases rápidas',
  ],
};

/**
 * Bass labels that differ from the guitar ones: chords have their own level plan (see exercises/chords.ts: a bass plays
 * the root, fifth and octave of each chord, there are no barre or power chords) and "Púa alterna" is "Alternancia"
 * (a bass is often played with the fingers).
 */
const BASS_LEVELS: Partial<Record<SkillId, string[]>> = {
  strings: LEVELS.strings!.map((l) => l.replace('Púa alterna', 'Alternancia')),
  chords: [
    'Mi y La: raíz, quinta y octava', 'Re, Sol y Do: la forma cerrada', 'Cambio entre dos raíces', 'Patrón de cuatro notas',
    'Cambios con la raíz en la cuerda La', 'Cambios entre todas las raíces', 'Fa', 'Cambios con el patrón de cuatro notas',
    'Raíz en la cuerda Mi o La', 'Línea a tempo sobre una progresión',
  ],
  strumming: [
    'Negras con el bombo', 'Dos raíces, una por compás', 'Corcheas con el bombo', 'Negras y corcheas con el bombo', 'Silencios en el patrón',
    'Cambio de raíz a mitad de compás', 'Más raíces: Re, Sol y Do', 'Contratiempos', 'Semicorcheas sueltas', 'Línea de bajo sobre una progresión',
  ],
  // A bass does not bend a whole tone: level 7 asks for the longest slides instead and the bend with release stays at a semitone.
  techniques: [
    'Slide de dos trastes', 'Slide largo', 'Hammer-on', 'Pull-off', 'Ligados en serie',
    'Bend de medio tono', 'Slides de cuatro y cinco trastes', 'Bend de medio tono y suelta', 'Mezcla de técnicas', 'Mezcla a tempo',
  ],
  ear: [
    'Dos notas graves: la tónica y otra', 'Tres notas, de grado en grado', 'Cuatro notas, de grado en grado', 'Saltos de tercera', 'Saltos de quinta y de octava',
    'Sin pista: solo de oído', 'Pentatónica completa, dos octavas', 'Escala mayor', 'Frases más largas (cinco notas)', 'Frases rápidas',
  ],
};

/** Short Spanish description of what a level adds, for menus and lesson headers (the bass has its own for chords and strings). */
export function levelLabel(skill: SkillId, level: number, instrument?: InstrumentId): string {
  const table = instrument && instrument !== 'guitar' ? BASS_LEVELS[skill] ?? LEVELS[skill] : LEVELS[skill];
  return table?.[Math.min(10, Math.max(1, Math.round(level))) - 1] ?? '';
}
