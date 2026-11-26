/** What a neutral screen shows for a target of any skill (placement test): text only, no game art. Pure. */
import { CHORDS } from '../exercises/chords';
import { pcName } from '../exercises/fretboard';
import { BASS_ROLE_ES, bassRoles, chordLabel, groupChords, stringNumber } from '../game/chords/names';
import { askView } from '../game/fretboard/ask';
import type { Exercise, TechniqueKind } from '../model/exercise';
import { INSTRUMENTS, noteName, noteNameWithOctave } from '../model/instrument';

export interface TargetInfo {
  /** Big line: "La2", "Mi menor". */
  big: string;
  /** Small line: where to play it. */
  small: string;
  /** MIDI notes the player has to sound (empty for a rhythm attack). */
  midis: number[];
  /** Chord name for a guitar chord target. */
  chord: string | null;
}

/** What a technique target asks, in plain Spanish: "Slide hasta Sol3", "Bend de un tono y suelta". */
export function techniqueText(k: TechniqueKind): string {
  const last = noteNameWithOctave(k.path[k.path.length - 1]);
  switch (k.technique) {
    case 'slide':
      return `Slide hasta ${last}`;
    case 'hammer':
      return `Hammer-on (ligado hacia arriba) hasta ${last}`;
    case 'pull':
      return `Pull-off (ligado hacia abajo) hasta ${last}`;
    case 'legato':
      return `Ligados: ${k.path.map(noteName).join(' · ')}`;
    default: {
      const tone = k.semitones === 2 ? 'un tono' : 'medio tono';
      return `Bend de ${tone}${k.release ? ' y suelta' : ''}`;
    }
  }
}

export function describeTarget(ex: Exercise, index: number): TargetInfo {
  const t = ex.targets[index];
  const k = t.kind;
  const inst = INSTRUMENTS[ex.instrument];
  if (k.type === 'attack') return { big: 'Toca', small: 'En cada golpe, a tiempo', midis: [], chord: null };
  if (k.type === 'anyOf') return { big: 'Libre', small: 'Cualquier nota de la escala', midis: k.midis, chord: null };
  if (ex.skill === 'fretboard' && (k.type === 'pitchClass' || k.type === 'note')) {
    // "Sol" and "cuerda La (5)" / "cualquier octava" / "octava 3": what Cartógrafo and Código ask, as plain text.
    const v = askView(ex.instrument, t);
    const detail = v.detail.charAt(0).toUpperCase() + v.detail.slice(1);
    return { big: v.big, small: detail, midis: k.type === 'note' ? [k.midi] : [], chord: null };
  }
  if (k.type === 'pitchClass') return { big: pcName(k.pc), small: 'Cualquier octava', midis: [], chord: null };
  if (k.type === 'technique') return { big: noteNameWithOctave(k.path[0]), small: techniqueText(k), midis: [k.path[0]], chord: null };
  if (k.type === 'chord') {
    const frets = inst.openStrings.map((_, s) => {
      const p = (k.shape ?? []).find((x) => x.string === s);
      return p ? String(p.fret) : 'x';
    });
    return { big: chordLabel(k.name), small: `Cuerdas (grave a aguda): ${frets.join(' ')}`, midis: k.midis, chord: k.name };
  }
  if (ex.skill === 'ear' && t.phrase !== undefined) {
    // Ear: the phrase is played by the game; the neutral screen can only say which note of which phrase comes.
    const phrases = [...new Set(ex.targets.map((x) => x.phrase))];
    const mine = ex.targets.filter((x) => x.phrase === t.phrase);
    return { big: noteNameWithOctave(k.midi), small: `Frase ${phrases.indexOf(t.phrase) + 1} · nota ${mine.indexOf(t) + 1} de ${mine.length}`, midis: [k.midi], chord: null };
  }
  const where = k.pos ? `Cuerda ${stringNumber(ex.instrument, k.pos.string)} · traste ${k.pos.fret}` : '';
  if (ex.skill === 'chords') {
    // Bass: root, fifth and octave of a chord are consecutive note targets.
    const groups = groupChords(ex);
    const g = [...groups].reverse().find((x) => index >= x.first);
    if (g && CHORDS[g.name]) {
      const role = bassRoles(g.count)[index - g.first];
      return { big: `${noteNameWithOctave(k.midi)} (${BASS_ROLE_ES[role]})`, small: `${chordLabel(g.name, ex.instrument)} · ${where}`, midis: [k.midi], chord: null };
    }
  }
  return { big: noteNameWithOctave(k.midi), small: where, midis: [k.midi], chord: null };
}
