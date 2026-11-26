/**
 * The map of Cartógrafo (pure): which cells of the neck have been discovered. Every right answer reveals the cells it
 * was about (the asked cell; every cell of the pitch or of the note name when no string was asked). Time never enters.
 */
import { askedPositions, fretboardMaxFret, fretboardZone, isNaturalPc } from '../../exercises/fretboard';
import { boardLayout, type BoardLayout } from '../frets/board';
import type { Target } from '../../model/exercise';
import { INSTRUMENTS, midiAt, type FretPos, type InstrumentId } from '../../model/instrument';

export const cellKey = (p: FretPos): string => `${p.string}:${p.fret}`;

export class FretMap {
  readonly total: number;
  private readonly known = new Set<string>();

  constructor(
    readonly instrument: InstrumentId,
    readonly level: number,
  ) {
    // Up to level 6 only white keys are asked, so only their cells can ever be revealed.
    this.total = fretboardZone(instrument, level).filter((p) => level >= 7 || isNaturalPc(midiAt(INSTRUMENTS[instrument], p))).length;
  }

  has(p: FretPos): boolean {
    return this.known.has(cellKey(p));
  }

  get count(): number {
    return this.known.size;
  }

  get complete(): boolean {
    return this.known.size >= this.total;
  }

  /** The cells a target is about (what a right answer reveals). */
  cellsOf(target: Target): FretPos[] {
    return askedPositions(this.instrument, target, this.level).filter((p) => p.fret <= fretboardMaxFret(this.level));
  }

  /** Reveals the cells of a target; returns the ones that were not known yet. */
  reveal(target: Target): FretPos[] {
    const fresh: FretPos[] = [];
    for (const p of this.cellsOf(target)) {
      const k = cellKey(p);
      if (this.known.has(k)) continue;
      this.known.add(k);
      fresh.push(p);
    }
    return fresh;
  }
}

/**
 * Layout of the map: the strip of Luciérnagas/Ninja stretched to the whole width (24 px per fret) with the rows packed
 * to fit up to six strings. `cellH` is the height of a cell of the map.
 */
export function mapLayout(zone: readonly FretPos[], width = 320, centerY = 102): { layout: BoardLayout; cellH: number } {
  const base = boardLayout(zone, width, centerY);
  const n = base.strings.length;
  const step = Math.min(24, Math.floor((width - 8) / base.slots));
  const left = Math.round((width - base.slots * step) / 2);
  const rowGap = n === 1 ? 0 : n <= 3 ? 22 : 13;
  const cellH = n === 1 ? 20 : rowGap - 1;
  return { layout: { ...base, step, left, nutX: left + step, right: left + base.slots * step, rowGap }, cellH };
}
