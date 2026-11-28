/**
 * What the profile remembers of the songs, inside the per-instrument progress blob (pure, tested without a browser):
 *  - `songBest`: the best round of each song + track + speed, `{ "<songId>": { "<track>@<speed %>": { stars, accuracy, at } } }`.
 *    A round over one section is stored under `<track>@<speed %>:s<section>`; only whole-song rounds answer "best of the song".
 *  - the heat map comes from the mastery the rounds already saved under the item ids `song:<id>t<track>:m<bar>:n<k>`:
 *    `heatOf` averages the current strength of the items of each section.
 */
import { currentStrength, type Mastery } from '../progress';
import type { SongMeta } from './library';

export interface SongBest {
  stars: 0 | 1 | 2 | 3;
  /** 0..1 */
  accuracy: number;
  /** Wall-clock ms. */
  at: number;
}

export const bestKey = (track: number, speed: number, section?: number) => `${track}@${Math.round(speed * 100)}${section === undefined ? '' : `:s${section}`}`;

function table(blob: unknown, id: string): Record<string, unknown> {
  const all = blob && typeof blob === 'object' ? (blob as { songBest?: unknown }).songBest : undefined;
  const t = all && typeof all === 'object' ? (all as Record<string, unknown>)[id] : undefined;
  return t && typeof t === 'object' ? (t as Record<string, unknown>) : {};
}

function asBest(v: unknown): SongBest | null {
  if (!v || typeof v !== 'object') return null;
  const { stars, accuracy, at } = v as Record<string, unknown>;
  if (typeof stars !== 'number' || typeof accuracy !== 'number' || !Number.isFinite(accuracy)) return null;
  return { stars: Math.min(3, Math.max(0, Math.round(stars))) as SongBest['stars'], accuracy, at: typeof at === 'number' ? at : 0 };
}

export function readBest(blob: unknown, id: string, track: number, speed: number, section?: number): SongBest | null {
  return asBest(table(blob, id)[bestKey(track, speed, section)]);
}

/** The best whole-song round of a track over every speed: the one with more stars, then more accuracy, then faster. */
export function bestOfTrack(blob: unknown, id: string, track: number): (SongBest & { speed: number }) | null {
  let best: (SongBest & { speed: number }) | null = null;
  for (const [k, v] of Object.entries(table(blob, id))) {
    const m = /^(\d+)@(\d+)$/.exec(k);
    const b = asBest(v);
    if (!m || !b || Number(m[1]) !== track) continue;
    const speed = Number(m[2]) / 100;
    if (!best || b.stars > best.stars || (b.stars === best.stars && (b.accuracy > best.accuracy || (b.accuracy === best.accuracy && speed > best.speed)))) best = { ...b, speed };
  }
  return best;
}

/** The blob with the round stored when it beats the stored one (stars first, then accuracy); other keys untouched. */
export function writeBest(blob: unknown, id: string, track: number, speed: number, round: SongBest, section?: number): { blob: Record<string, unknown>; improved: boolean; previous: SongBest | null } {
  const base = blob && typeof blob === 'object' ? { ...(blob as Record<string, unknown>) } : {};
  const previous = readBest(base, id, track, speed, section);
  const improved = !previous || round.stars > previous.stars || (round.stars === previous.stars && round.accuracy > previous.accuracy);
  if (improved) {
    const all = base.songBest && typeof base.songBest === 'object' ? { ...(base.songBest as Record<string, unknown>) } : {};
    all[id] = { ...table(base, id), [bestKey(track, speed, section)]: round };
    base.songBest = all;
  }
  return { blob: base, improved, previous };
}

/** Removes everything the profile remembers of a song (best rounds and mastery items) from the blob. */
export function forgetSong(blob: unknown, id: string): Record<string, unknown> {
  const base = blob && typeof blob === 'object' ? { ...(blob as Record<string, unknown>) } : {};
  if (base.songBest && typeof base.songBest === 'object') {
    const all = { ...(base.songBest as Record<string, unknown>) };
    delete all[id];
    base.songBest = all;
  }
  const m = base.mastery;
  if (m && typeof m === 'object' && (m as { items?: unknown }).items && typeof (m as { items?: unknown }).items === 'object') {
    const items = { ...(m as { items: Record<string, unknown> }).items };
    for (const k of Object.keys(items)) if (k.startsWith(`song:${id}t`)) delete items[k];
    base.mastery = { ...(m as object), items };
  }
  return base;
}

export interface HeatSection {
  name: string;
  from: number;
  to: number;
  /** Mean current strength 0..1 of the items of the section already played, null when none. */
  strength: number | null;
  /** Items of the section already played. */
  seen: number;
}

const ITEM = /^song:([0-9a-f]+)t(\d+):m(\d+):n\d+$/;

/** One value per section of a song for a track: how well the notes of that section are known (a map of weak bars). */
export function heatOf(mastery: Mastery, meta: SongMeta, track: number, now: number): HeatSection[] {
  const sums = meta.sections.map(() => ({ sum: 0, n: 0 }));
  for (const [id, item] of Object.entries(mastery.items)) {
    const m = ITEM.exec(id);
    if (!m || m[1] !== meta.id || Number(m[2]) !== track) continue;
    const bar = Number(m[3]) - 1;
    const s = meta.sections.findIndex((x) => bar >= x.from && bar < x.to);
    if (s < 0) continue;
    sums[s].sum += currentStrength(item, now);
    sums[s].n++;
  }
  return meta.sections.map((s, i) => ({ ...s, strength: sums[i].n ? sums[i].sum / sums[i].n : null, seen: sums[i].n }));
}

/** The weakest section already played (lowest strength): null when nothing was played or everything is above `below`. */
export function weakest(heat: HeatSection[], below = 0.85): HeatSection | null {
  const seen = heat.filter((h) => h.strength !== null && h.strength < below).sort((a, b) => a.strength! - b.strength!);
  return seen[0] ?? null;
}
