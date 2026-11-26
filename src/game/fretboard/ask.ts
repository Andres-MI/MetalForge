/** What a fretboard target looks like to the player (pure text, shared by Cartógrafo and Código). */
import { fretboardAsk, fretboardZone, octaveOf, pcName, stringName } from '../../exercises/fretboard';
import type { Target } from '../../model/exercise';
import { INSTRUMENTS, midiAt, type InstrumentId } from '../../model/instrument';
import { stringNumber } from '../chords/names';

export interface AskView {
  /** The name to show big: "Sol", "Sib", "Sol3" (exact octave). */
  big: string;
  /** Just the note name ("Sol"), without octave. */
  name: string;
  /** Second line: "cuerda La (5)", "cualquier octava", "octava 3, en cualquier cuerda". */
  detail: string;
  /** Asked string index, or null. */
  string: number | null;
  octave: number | null;
  pc: number;
  /** True when the name is spelled with a flat (the heard notes are then spelled the same way). */
  flat: boolean;
}

export function askView(instrument: InstrumentId, target: Pick<Target, 'itemId'>): AskView {
  const a = fretboardAsk(target);
  let detail = 'cualquier octava';
  if (a.string !== null) detail = `cuerda ${stringName(instrument, a.string)} (${stringNumber(instrument, a.string)})`;
  else if (a.octave !== null) detail = `octava ${a.octave}, en cualquier cuerda`;
  return { big: a.octave === null ? a.name : `${a.name}${a.octave}`, name: a.name, detail, string: a.string, octave: a.octave, pc: a.pc, flat: a.accidental === 'flat' };
}

/** Name of a note the player sounded, spelled like the question ("Tocaste Sib"). */
export function heardName(midi: number, flat: boolean): string {
  return pcName(midi, flat ? 'flat' : 'sharp');
}

/** "Tocaste Sib"; when the name is right but the octave is not (exact-octave levels) it says so: "Tocaste Sol3: pide la octava 2". */
export function heardMessage(view: AskView, midi: number): string {
  const name = heardName(midi, view.flat);
  if (view.octave !== null && ((midi % 12) + 12) % 12 === view.pc) return `Tocaste ${name}${octaveOf(midi)}: pide la octava ${view.octave}`;
  return `Tocaste ${name}`;
}

/** Every MIDI note of the level's neck that answers a target (lowest first): its pitch, or each octave of its name. */
export function answersOf(instrument: InstrumentId, target: Target, level: number): number[] {
  const k = target.kind;
  if (k.type === 'note') return [k.midi];
  if (k.type !== 'pitchClass') return [];
  const inst = INSTRUMENTS[instrument];
  return [...new Set(fretboardZone(instrument, level).map((p) => midiAt(inst, p)).filter((m) => m % 12 === k.pc))].sort((a, b) => a - b);
}
