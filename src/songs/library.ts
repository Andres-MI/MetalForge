/**
 * The song library: the files the player loaded, kept in the profile storage (IndexedDB behind `KeyValueStorage`) so they do not
 * have to be loaded again. Pure: it never touches alphaTab, so the library scene can use it without loading that chunk. The scene
 * reads the file with `read.ts`, builds the `SongMeta` with `metaOf` and hands both here.
 *
 * Keys: `songs:index` = the list of `SongMeta` (no bytes, so listing is cheap); `songs:file:<id>` = `{ bytes }` of each file.
 * The best result of a song and the heat map of its bars live in the per-instrument progress blob (`songBest` and the mastery):
 * see `progress.ts`.
 */
import type { KeyValueStorage } from '../profile/store';
import type { InstrumentId } from '../model/instrument';
import { sectionsOf, suggestTrack } from './convert';
import type { SongData, TrackKind } from './types';

/** Largest file accepted (a long Guitar Pro 5 file is a few hundred kB; a .gp with embedded audio can be much bigger). */
export const MAX_SONG_BYTES = 8 * 1024 * 1024;
export const MAX_SONGS = 60;

export interface SongMetaTrack {
  index: number;
  name: string;
  kind: TrackKind;
  tuning: number[];
  capo: number;
  notes: number;
  /** Offered to the player (fretted, not drums, with notes). */
  playable: boolean;
}

export interface SongMeta {
  id: string;
  title: string;
  artist: string;
  fileName: string;
  size: number;
  added: number;
  seconds: number;
  bars: number;
  sections: { name: string; from: number; to: number }[];
  tracks: SongMetaTrack[];
  /** Track that fits each instrument best (index in `tracks`), null when none is playable. */
  suggested: Record<InstrumentId, number | null>;
}

export function metaOf(data: SongData, fileName: string, size: number, now: number): SongMeta {
  return {
    id: data.id,
    title: data.title,
    artist: data.artist,
    fileName,
    size,
    added: now,
    seconds: data.seconds,
    bars: data.bars.length,
    sections: sectionsOf(data).map((s) => ({ name: s.name, from: s.from, to: s.to })),
    suggested: { guitar: suggestTrack(data, 'guitar')?.index ?? null, bass4: suggestTrack(data, 'bass4')?.index ?? null, bass5: suggestTrack(data, 'bass5')?.index ?? null },
    tracks: data.tracks.map((t) => ({ index: t.index, name: t.name, kind: t.kind, tuning: t.tuning, capo: t.capo, notes: t.notes, playable: t.stringed && !t.percussion && t.notes > 0 })),
  };
}

/** The track of a stored song that fits the instrument (null when there is none). */
export function suggestTrackOf(meta: SongMeta, instrument: InstrumentId): SongMetaTrack | null {
  const i = meta.suggested?.[instrument];
  return (i === null || i === undefined ? undefined : meta.tracks[i]) ?? meta.tracks.find((t) => t.playable) ?? null;
}

const INDEX = 'songs:index';
const fileKey = (id: string) => `songs:file:${id}`;

/** Why a file was not stored (the message is for the player, in Spanish). */
export class LibraryError extends Error {}

function sanitizeIndex(raw: unknown): SongMeta[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((m): m is SongMeta => !!m && typeof m === 'object' && typeof (m as SongMeta).id === 'string' && Array.isArray((m as SongMeta).tracks) && Array.isArray((m as SongMeta).sections));
}

export class SongLibrary {
  constructor(private readonly storage: KeyValueStorage) {}

  /** Newest first. */
  async list(): Promise<SongMeta[]> {
    return sanitizeIndex(await this.storage.get(INDEX)).sort((a, b) => b.added - a.added);
  }

  async get(id: string): Promise<SongMeta | undefined> {
    return (await this.list()).find((m) => m.id === id);
  }

  /** Stores (or replaces: the same file has the same id) a song. Throws `LibraryError` when it does not fit. */
  async add(meta: SongMeta, bytes: Uint8Array): Promise<{ replaced: boolean }> {
    if (bytes.length > MAX_SONG_BYTES) throw new LibraryError(`El archivo pesa ${(bytes.length / 1048576).toFixed(1)} MB: el máximo son ${MAX_SONG_BYTES / 1048576} MB.`);
    const all = await this.list();
    const replaced = all.some((m) => m.id === meta.id);
    if (!replaced && all.length >= MAX_SONGS) throw new LibraryError(`La biblioteca está llena (${MAX_SONGS} canciones): borra alguna.`);
    await this.storage.set(fileKey(meta.id), { bytes });
    await this.storage.set(INDEX, [...all.filter((m) => m.id !== meta.id), meta]);
    return { replaced };
  }

  async bytes(id: string): Promise<Uint8Array | undefined> {
    const f = (await this.storage.get(fileKey(id))) as { bytes?: unknown } | undefined;
    return f?.bytes instanceof Uint8Array ? f.bytes : undefined;
  }

  async remove(id: string): Promise<void> {
    await this.storage.delete(fileKey(id));
    await this.storage.set(INDEX, (await this.list()).filter((m) => m.id !== id));
  }
}
