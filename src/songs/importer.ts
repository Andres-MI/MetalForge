/**
 * Loading a file into the library: size check, alphaTab reads it, the library stores bytes + the facts the library scene shows.
 * It imports alphaTab (through `read.ts`), so scenes load THIS module with `import()` only when a file is dropped or a song opened.
 */
import { LibraryError, MAX_SONG_BYTES, metaOf, type SongLibrary, type SongMeta } from './library';
import { readFile, SongReadError } from './read';

export interface ImportOk {
  ok: true;
  meta: SongMeta;
  replaced: boolean;
}
export interface ImportFail {
  ok: false;
  /** For the player, in Spanish. */
  message: string;
}

/** Accepts a `File` (or anything shaped like one). Never throws: a failure is a message. */
export async function importSongFile(library: SongLibrary, file: { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer> }, now: number): Promise<ImportOk | ImportFail> {
  if (file.size > MAX_SONG_BYTES) return { ok: false, message: `El archivo pesa ${(file.size / 1048576).toFixed(1)} MB: el máximo son ${MAX_SONG_BYTES / 1048576} MB.` };
  if (file.size === 0) return { ok: false, message: 'El archivo está vacío.' };
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return { ok: false, message: 'No se pudo leer el archivo.' };
  }
  try {
    const loaded = readFile(bytes);
    const meta = metaOf(loaded.data, file.name, bytes.length, now);
    if (!meta.tracks.some((t) => t.playable)) return { ok: false, message: 'Ese archivo no tiene pistas de guitarra ni de bajo (solo batería o teclados).' };
    const { replaced } = await library.add(meta, bytes);
    return { ok: true, meta, replaced };
  } catch (e) {
    if (e instanceof SongReadError || e instanceof LibraryError) return { ok: false, message: e.message };
    return { ok: false, message: 'No se pudo guardar la canción en el perfil.' };
  }
}
