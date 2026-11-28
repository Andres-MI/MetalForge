/** The song library and what the profile remembers of songs (best rounds, heat map, forgetting a song). */
import { describe, expect, it } from 'vitest';
import { updateMastery, emptyMastery, toJSON } from '../src/progress';
import { MemoryStorage } from '../src/profile/memory';
import { ProfileStore } from '../src/profile/store';
import { convertSong } from '../src/songs/convert';
import { importSongFile } from '../src/songs/importer';
import { LibraryError, MAX_SONG_BYTES, MAX_SONGS, metaOf, SongLibrary, suggestTrackOf } from '../src/songs/library';
import { bestOfTrack, forgetSong, heatOf, readBest, weakest, writeBest } from '../src/songs/progress';
import { exportGp, readTex } from '../src/songs/read';

const TEX = `\\title "Faro" \\artist "Prueba" \\tempo 100 \\tuning (e4 b3 g3 d3 a2 e2) \\instrument 29
\\track "Guitarra" \\staff{tabs} \\ts 4 4
\\section "Intro" :4 0.6 0.6 0.6 0.6 | :4 2.6 2.6 2.6 2.6 |
\\section "Final" :4 3.6 3.6 3.6 3.6 | :4 5.6 5.6 5.6 5.6 |
\\track "Bateria" \\instrument percussion \\staff{score} :4 42 38 36 38 |`;

const file = (name: string, bytes: Uint8Array) => ({ name, size: bytes.length, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer });

describe('library', () => {
  const song = readTex(TEX);
  const gp = exportGp(song.score);

  it('stores a song, lists it with its facts and gives the bytes back', async () => {
    const lib = new SongLibrary(new MemoryStorage());
    const meta = metaOf(song.data, 'faro.gp', gp.length, 1000);
    expect(meta.tracks.map((t) => [t.name, t.playable])).toEqual([
      ['Guitarra', true],
      ['Bateria', false],
    ]);
    expect(meta.sections.map((s) => s.name)).toEqual(['Intro', 'Final']);
    expect(suggestTrackOf(meta, 'guitar')?.name).toBe('Guitarra');
    expect(suggestTrackOf(meta, 'bass4')?.name).toBe('Guitarra'); // the only one there is
    expect((await lib.add(meta, gp)).replaced).toBe(false);
    expect((await lib.list()).map((m) => m.title)).toEqual(['Faro']);
    expect(await lib.bytes(meta.id)).toEqual(gp);
    expect((await lib.add(meta, gp)).replaced).toBe(true);
    expect((await lib.list()).length).toBe(1);
    await lib.remove(meta.id);
    expect(await lib.list()).toEqual([]);
    expect(await lib.bytes(meta.id)).toBeUndefined();
  });

  it('refuses too big files and a full library with a message', async () => {
    const lib = new SongLibrary(new MemoryStorage());
    const meta = metaOf(song.data, 'x.gp', 10, 1);
    await expect(lib.add(meta, new Uint8Array(MAX_SONG_BYTES + 1))).rejects.toThrow(LibraryError);
    for (let i = 0; i < MAX_SONGS; i++) await lib.add({ ...meta, id: `id${i}` }, new Uint8Array(4));
    await expect(lib.add({ ...meta, id: 'one-more' }, new Uint8Array(4))).rejects.toThrow(/llena/);
  });

  it('imports a file, and says why when it cannot', async () => {
    const lib = new SongLibrary(new MemoryStorage());
    const ok = await importSongFile(lib, file('faro.gp', gp), 5);
    expect(ok.ok && ok.meta.title).toBe('Faro');
    expect((await lib.list()).length).toBe(1);
    const again = await importSongFile(lib, file('faro-copia.gp', gp), 6);
    expect(again.ok && again.replaced).toBe(true);
    const bad = await importSongFile(lib, file('foto.png', new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13])), 7);
    expect(bad).toMatchObject({ ok: false });
    expect(!bad.ok && bad.message).toMatch(/Guitar Pro|leer/);
    const huge = await importSongFile(lib, { name: 'enorme.gp', size: MAX_SONG_BYTES + 5, arrayBuffer: async () => new ArrayBuffer(0) }, 8);
    expect(!huge.ok && huge.message).toMatch(/MB/);
    const empty = await importSongFile(lib, file('vacio.gp', new Uint8Array(0)), 9);
    expect(!empty.ok && empty.message).toMatch(/vacío/);
    expect((await lib.list()).length).toBe(1);
  });

  it('keeps the files in the profile storage next to the profile', async () => {
    const store = new ProfileStore(new MemoryStorage());
    const lib = new SongLibrary(store.storage);
    await lib.add(metaOf(song.data, 'faro.gp', gp.length, 1), gp);
    await store.setInstrument('bass4');
    expect((await new SongLibrary(store.storage).list()).length).toBe(1);
  });
});

describe('what the profile remembers', () => {
  const song = readTex(TEX);
  const meta = metaOf(song.data, 'faro.gp', 100, 1);
  const DAY = 86_400_000;

  it('keeps the best whole-song round per track and speed (stars, then accuracy)', () => {
    let blob: unknown = { mastery: { items: {} }, keep: 1 };
    const a = writeBest(blob, meta.id, 0, 0.8, { stars: 2, accuracy: 0.8, at: 1 });
    expect(a.improved).toBe(true);
    blob = a.blob;
    expect(writeBest(blob, meta.id, 0, 0.8, { stars: 1, accuracy: 0.99, at: 2 }).improved).toBe(false);
    expect(writeBest(blob, meta.id, 0, 0.8, { stars: 2, accuracy: 0.9, at: 3 }).improved).toBe(true);
    blob = writeBest(blob, meta.id, 0, 1, { stars: 3, accuracy: 0.97, at: 4 }).blob;
    blob = writeBest(blob, meta.id, 0, 0.5, { stars: 1, accuracy: 0.6, at: 5 }, 1).blob; // a section round
    expect(readBest(blob, meta.id, 0, 0.8)).toMatchObject({ stars: 2 });
    expect(readBest(blob, meta.id, 0, 0.5)).toBeNull(); // sections do not answer the whole-song question
    expect(readBest(blob, meta.id, 0, 0.5, 1)).toMatchObject({ stars: 1 });
    expect(bestOfTrack(blob, meta.id, 0)).toMatchObject({ stars: 3, speed: 1 });
    expect(bestOfTrack(blob, meta.id, 1)).toBeNull();
    expect((blob as { keep: number }).keep).toBe(1);
  });

  it('draws the heat map from the mastery of the bars, per section, and finds the weak one', () => {
    const plan = convertSong(song.data, { track: 0, instrument: 'guitar' });
    const t0 = 1_000_000;
    // the second section is played badly, the first one well
    const results = plan.exercise.targets.map((t, i) => ({ itemId: t.itemId, judgement: i < 8 ? ('hit' as const) : ('miss' as const), delta: 0 }));
    const m = updateMastery(emptyMastery(), results, t0);
    const heat = heatOf(m, meta, 0, t0 + DAY / 24);
    expect(heat.map((h) => h.name)).toEqual(['Intro', 'Final']);
    expect(heat[0].strength!).toBeGreaterThan(heat[1].strength!);
    expect(heat[0].seen).toBe(8);
    expect(weakest(heat)?.name).toBe('Final');
    expect(heatOf(emptyMastery(), meta, 0, t0).every((h) => h.strength === null)).toBe(true);
    expect(heatOf(m, meta, 1, t0).every((h) => h.strength === null)).toBe(true); // another track
  });

  it('forgets a song: its best rounds and its mastery items, nothing else', () => {
    const plan = convertSong(song.data, { track: 0, instrument: 'guitar' });
    const m = updateMastery(emptyMastery(), plan.exercise.targets.map((t) => ({ itemId: t.itemId, judgement: 'hit' as const, delta: 0 })), 1);
    m.items['frets:guitar:s0:f3'] = m.items[plan.exercise.targets[0].itemId];
    let blob: unknown = { mastery: toJSON(m), arcadeBest: { 'salto:1': { score: 5, bestCombo: 2 } } };
    blob = writeBest(blob, meta.id, 0, 1, { stars: 3, accuracy: 1, at: 1 }).blob;
    const after = forgetSong(blob, meta.id) as { mastery: { items: Record<string, unknown> }; songBest: Record<string, unknown>; arcadeBest: unknown };
    expect(Object.keys(after.mastery.items)).toEqual(['frets:guitar:s0:f3']);
    expect(after.songBest[meta.id]).toBeUndefined();
    expect(after.arcadeBest).toEqual({ 'salto:1': { score: 5, bestCombo: 2 } });
  });
});
