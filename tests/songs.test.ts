/**
 * Songs: alphaTab reads the file (alphaTex written here, plus a real .gp exported by alphaTab itself: the repository carries no
 * copyrighted Guitar Pro file), `convertSong` turns a track into a timed Exercise, and the robot plays it through the real
 * detector and Judge. Every melody below is invented for these tests.
 */
import { describe, expect, it } from 'vitest';
import { INSTRUMENTS, positionsFor, type InstrumentId } from '../src/model/instrument';
import { chordNameOf, convertSong, playableTracks, sectionsOf, suggestTrack, type SongPlan } from '../src/songs/convert';
import { songId } from '../src/songs/id';
import { exportGp, readFile, readTex, SongReadError } from '../src/songs/read';
import { minTargetGap } from '../src/scoring/judge';
import { runRobot } from './helpers/robot';

/** Guitar riff: single notes, a hammer-on, a slide, a dead note, a power chord with a name, a three-note chord, bends. */
const GUITAR = `
\\title "Marea" \\artist "Prueba" \\tempo 80 \\tuning (e4 b3 g3 d3 a2 e2) \\instrument 29
\\track "Guitarra" \\staff{tabs} \\ts 4 4
\\section "Tema" :4 0.6 3.6 5.6{h} 7.6 | :4 0.5 2.5{sl} 4.5 3.5 | :8 0.4 0.4 3.4{x} 0.4 2.4 0.4 3.4 0.4 |
\\section "Estribillo" :2 (0.6 2.5){ch "E5"} (2.5 2.4 2.3) | :2 3.3{b (0 4)} r | :4 3.3{b (0 2 2 0)} r :2 5.3 | :1 (0.6 2.5 2.4 1.3)
`;

/** Bass line with a tie, a rest and a slide. */
const BASS = `
\\title "Fondo" \\artist "Prueba" \\tempo 80 \\tuning (g2 d2 a1 e1) \\instrument 33
\\track "Bajo" \\staff{tabs} \\ts 4 4
\\section "Verso" :4 0.4 0.4 3.4 0.4 | :4 0.3 0.3 2.3 0.3 | :2 0.4 -.4 | :4 0.4 3.4 5.4 r |
\\section "Puente" :4 5.4{sl} 7.4 5.4 3.4 | :1 0.4
`;

/** Several tracks: drums (must not be offered), a drop-D guitar, a 7-string with a capo and a bass. */
const BAND = `
\\title "Banda" \\tempo 100 \\tuning (e4 b3 g3 d3 a2 e2) \\instrument 29
\\track "Guitarra" \\staff{tabs} \\ts 4 4
:4 0.6 0.6 0.6 0.6 | :4 3.5 3.5 3.5 3.5 |
\\track "Bateria" \\instrument percussion \\staff{score}
:4 42 38 36 38 | :4 42 38 36 38 |
\\track "Drop D" \\staff{tabs} \\tuning (e4 b3 g3 d3 a2 d2) \\instrument 30
:4 0.6 0.6 0.6 0.6 | :4 2.6 2.6 2.6 2.6 |
\\track "Siete" \\staff{tabs} \\tuning (e4 b3 g3 d3 a2 e2 b1) \\instrument 30 \\capo 2
:4 0.7 0.7 0.7 0.7 | :4 0.6 0.6 0.6 0.6 |
\\track "Bajo" \\staff{tabs} \\tuning (g2 d2 a1 e1) \\instrument 33
:4 0.4 0.4 0.4 0.4 | :4 3.4 3.4 3.4 3.4 |
`;

const guitar = readTex(GUITAR);
const bass = readTex(BASS);
const band = readTex(BAND);

describe('reading', () => {
  it('reads title, artist, bars, sections and the tempo as seconds', () => {
    const d = guitar.data;
    expect(d.title).toBe('Marea');
    expect(d.artist).toBe('Prueba');
    expect(d.bars.length).toBe(7);
    // 80 bpm: a 4/4 bar lasts 3 s
    expect(d.bars[1].startSec).toBeCloseTo(3, 3);
    expect(d.seconds).toBeCloseTo(21, 2);
    expect(sectionsOf(d).map((s) => [s.name, s.from, s.to])).toEqual([
      ['Tema', 0, 3],
      ['Estribillo', 3, 7],
    ]);
  });

  it('unrolls repeats like the synthesizer and follows tempo changes', () => {
    const s = readTex(`\\title "Rep" \\tempo 120 \\tuning (e4 b3 g3 d3 a2 e2)
\\track "G" \\staff{tabs} \\ts 4 4
\\ro :4 0.6 0.6 0.6 0.6 | \\rc 2 :4 2.6 2.6 2.6 2.6 | \\tempo 60 :4 3.6 3.6 3.6 3.6 |`);
    const d = s.data;
    expect(d.bars.map((b) => b.scoreIndex)).toEqual([0, 1, 0, 1, 2]);
    expect(d.bars[1].startSec).toBeCloseTo(2, 3); // 120 bpm: 2 s a bar
    expect(d.bars[4].tempo).toBe(60);
    expect(d.bars[4].endSec - d.bars[4].startSec).toBeCloseTo(4, 3); // 60 bpm: 4 s
    expect(d.tempos.map((t) => t.bpm)).toContain(60);
    // the second pass of the repeat has its own beats, in time order
    const secs = d.beats[0].map((b) => b.sec);
    expect(secs).toEqual([...secs].sort((a, b) => a - b));
    expect(d.beats[0].length).toBe(20);
  });

  it('puts blocks of 4 bars when the file has no markers', () => {
    const s = readTex(`\\title "x" \\tempo 100 \\tuning (e4 b3 g3 d3 a2 e2)
\\track "G" \\staff{tabs} \\ts 4 4
${Array.from({ length: 10 }, () => ':1 0.6').join(' | ')} |`);
    const sec = sectionsOf(s.data);
    expect(sec.every((x) => x.automatic)).toBe(true);
    expect(sec.map((x) => [x.from, x.to])).toEqual([
      [0, 4],
      [4, 10],
    ]); // the 2-bar tail joins the last block
  });

  it('does not offer drums, and describes the other tracks', () => {
    const d = band.data;
    expect(d.tracks.map((t) => [t.name, t.percussion, t.stringed, t.kind])).toEqual([
      ['Guitarra', false, true, 'guitar'],
      ['Bateria', true, false, 'other'],
      ['Drop D', false, true, 'guitar'],
      ['Siete', false, true, 'guitar'],
      ['Bajo', false, true, 'bass'],
    ]);
    expect(playableTracks(d).map((t) => t.name)).toEqual(['Guitarra', 'Drop D', 'Siete', 'Bajo']);
    expect(d.tracks[3].tuning.length).toBe(7);
    expect(d.tracks[3].capo).toBe(2);
  });

  it('suggests the track that fits the instrument', () => {
    expect(suggestTrack(band.data, 'guitar')?.name).toBe('Guitarra');
    expect(suggestTrack(band.data, 'bass4')?.name).toBe('Bajo');
    expect(suggestTrack(band.data, 'bass5')?.name).toBe('Bajo');
    expect(suggestTrack(readTex(`\\title "d" \\track "D" \\instrument percussion \\staff{score} :4 42 38 | `).data, 'guitar')).toBeNull();
  });

  it('rejects files that are not Guitar Pro with a message for the player', () => {
    expect(() => readFile(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toThrow(SongReadError);
    try {
      readFile(new TextEncoder().encode('esto no es un archivo de guitarra'));
    } catch (e) {
      expect((e as Error).message).toMatch(/Guitar Pro|leer/);
    }
  });

  it('gives each file its own id', () => {
    expect(songId(new Uint8Array([1, 2, 3]))).not.toBe(songId(new Uint8Array([1, 2, 4])));
    expect(guitar.data.id).not.toBe(bass.data.id);
  });
});

describe('converting', () => {
  const plan = convertSong(guitar.data, { track: 0, instrument: 'guitar' });
  const kinds = plan.exercise.targets.map((t) => t.kind.type);

  it('makes a timed exercise on the beat axis of the tempo', () => {
    const ex = plan.exercise;
    expect(ex.timed).toBe(true);
    expect(ex.skill).toBe('songs');
    expect(ex.bpm).toBe(80);
    expect(ex.targets[0].beat).toBe(0);
    expect(ex.targets[1].beat).toBeCloseTo(1, 6);
    const beats = ex.targets.map((t) => t.beat!);
    expect(beats).toEqual([...beats].sort((a, b) => a - b));
    expect(plan.bars.length).toBe(7);
    expect(plan.bars[1].startBeat).toBeCloseTo(4, 6);
  });

  it('turns single notes into notes with the sounding pitch and a position', () => {
    const t = plan.exercise.targets[0].kind;
    expect(t).toMatchObject({ type: 'note', midi: 40, pos: { string: 0, fret: 0 } });
    const second = plan.exercise.targets[1].kind;
    expect(second).toMatchObject({ type: 'note', midi: 43 });
  });

  it('makes hammer-ons, slides and bends techniques and does not repeat their destination as a target', () => {
    const techs = plan.exercise.targets.filter((t) => t.kind.type === 'technique').map((t) => t.kind);
    expect(techs).toMatchObject([
      { technique: 'hammer', path: [45, 47] },
      { technique: 'slide', path: [47, 49] },
      { technique: 'bend', path: [58], semitones: 2 },
      { technique: 'bend', path: [58], semitones: 1, release: true },
    ]);
    // 7.6 (the hammered note) and 4.5 (the slide's end) are not plucked: no target has them as its own note
    expect(plan.exercise.targets.some((t) => t.kind.type === 'note' && (t.kind.midi === 47 && t.beat === 3))).toBe(false);
    expect(plan.counts.techniques).toBe(4);
  });

  it('does not ask for dead notes and groups simultaneous notes as chords (with the name of the file)', () => {
    expect(plan.counts.dead).toBe(1);
    expect(plan.notes.filter((n) => n.reason === 'dead').length).toBe(1);
    const chords = plan.exercise.targets.filter((t) => t.kind.type === 'chord').map((t) => t.kind);
    expect(chords).toMatchObject([
      { name: 'E5', midis: [40, 47] },
      { midis: [47, 52, 57] },
      { midis: [40, 47, 52, 56] },
    ]);
    const first = chords[0];
    if (first.type !== 'chord') throw new Error();
    expect(first.shape).toEqual([
      { string: 0, fret: 0 },
      { string: 1, fret: 2 },
    ]);
    expect(kinds.filter((k) => k === 'chord').length).toBe(3);
  });

  it('ignores ties and rests', () => {
    const b = convertSong(bass.data, { track: 0, instrument: 'bass4' });
    // 4 + 4 + (half note and its tie = 1) + (3 notes and a rest) + (slide pair = 1, plus 2) + 1
    expect(b.exercise.targets.length).toBe(4 + 4 + 1 + 3 + 3 + 1);
    expect(b.exercise.targets.every((t) => t.kind.type !== 'chord')).toBe(true);
  });

  it('has stable ids per song, track and bar, whatever the range or the speed', () => {
    const ids = plan.exercise.targets.map((t) => t.itemId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe(`song:${guitar.data.id}t0:m1:n1`);
    const part = convertSong(guitar.data, { track: 0, instrument: 'guitar', fromBar: 3, toBar: 5, speed: 0.6 });
    const same = part.exercise.targets[0].itemId;
    expect(ids).toContain(same);
    expect(same).toMatch(/:m4:n1$/);
  });

  it('limits to a range of bars, which starts at beat 0, and scales the tempo for the speed', () => {
    const part = convertSong(guitar.data, { track: 0, instrument: 'guitar', fromBar: 3, toBar: 5, speed: 0.5 });
    expect(part.exercise.bpm).toBe(40);
    expect(part.exercise.targets[0].beat).toBe(0);
    expect(part.exercise.targets.length).toBeLessThan(plan.exercise.targets.length);
    expect(part.bars.map((b) => b.index)).toEqual([3, 4]);
    expect(part.startSec).toBeCloseTo(9, 3);
    // beats do not depend on the speed: the same note keeps its beat, only bpm changes
    const full = convertSong(guitar.data, { track: 0, instrument: 'guitar', fromBar: 3, toBar: 5 });
    expect(part.exercise.targets.map((t) => t.beat)).toEqual(full.exercise.targets.map((t) => t.beat));
    // minimum gap in seconds doubles at half speed
    expect(minTargetGap(part.exercise)).toBeCloseTo(2 * minTargetGap(full.exercise), 6);
  });

  it('follows the tempo changes of the file on the beat axis', () => {
    const s = readTex(`\\title "T" \\tempo 120 \\tuning (e4 b3 g3 d3 a2 e2)
\\track "G" \\staff{tabs} \\ts 4 4
:4 0.6 0.6 0.6 0.6 | \\tempo 60 :4 2.6 2.6 2.6 2.6 |`);
    const p = convertSong(s.data, { track: 0, instrument: 'guitar' });
    expect(p.exercise.bpm).toBe(120);
    const secs = p.exercise.targets.map((t) => ((t.beat ?? 0) * 60) / 120);
    // first bar: 0.5 s per note; second bar (60 bpm): 1 s per note
    expect(secs[1]).toBeCloseTo(0.5, 6);
    expect(secs[4]).toBeCloseTo(2, 6);
    expect(secs[5] - secs[4]).toBeCloseTo(1, 6);
    expect(p.bars[1].tempo).toBe(60);
  });

  it('plays the destinations of a legato as picked notes with techniques off', () => {
    const p = convertSong(guitar.data, { track: 0, instrument: 'guitar', techniques: false });
    expect(p.exercise.targets.some((t) => t.kind.type === 'technique')).toBe(false);
  });

  it('names chords from their notes', () => {
    expect(chordNameOf([40, 47, 52])).toBe('E5');
    expect(chordNameOf([40, 47])).toBe('E5');
    expect(chordNameOf([45, 52, 57, 60, 64])).toBe('Am');
    expect(chordNameOf([43, 47, 50, 53])).toBe('G7');
  });
});

describe('the player instrument', () => {
  it('warns about a tuning that is not the player\'s and about the strings', () => {
    const drop = convertSong(band.data, { track: 2, instrument: 'guitar' });
    expect(drop.warnings.map((w) => w.kind)).toContain('tuning');
    expect(drop.warnings.find((w) => w.kind === 'tuning')!.text).toMatch(/cuerda grave/);
    // D2 (38) is below the lowest string of a standard guitar: those notes are impossible and not scored
    expect(drop.counts.impossible).toBe(4);
    expect(drop.exercise.targets.length).toBe(4);
    expect(drop.notes.filter((n) => n.reason === 'impossible').length).toBe(4);
    expect(drop.warnings.map((w) => w.kind)).toContain('impossible');
    // the bass of 5 strings plays it fine and so does a standard guitar
    const seven = convertSong(band.data, { track: 3, instrument: 'guitar' });
    expect(seven.warnings.map((w) => w.kind)).toEqual(expect.arrayContaining(['strings', 'capo', 'impossible']));
  });

  it('never asks for a note the instrument cannot give', () => {
    for (const instrument of ['guitar', 'bass4', 'bass5'] as InstrumentId[])
      for (const d of [guitar.data, bass.data, band.data])
        for (const tr of playableTracks(d)) {
          const p = convertSong(d, { track: tr.index, instrument });
          const inst = INSTRUMENTS[instrument];
          for (const t of p.exercise.targets) {
            const midis = t.kind.type === 'note' ? [t.kind.midi] : t.kind.type === 'chord' ? t.kind.midis : t.kind.type === 'technique' ? t.kind.path : [];
            for (const m of midis) expect(positionsFor(inst, m).length, `${instrument} ${tr.name} midi ${m}`).toBeGreaterThan(0);
          }
        }
  });

  it('puts the same fret numbers as the file when the tuning matches', () => {
    const p = convertSong(guitar.data, { track: 0, instrument: 'guitar' });
    const frets = p.notes.filter((n) => n.kind === 'note').slice(0, 3).map((n) => `${n.positions[0].string}/${n.positions[0].fret}`);
    expect(frets).toEqual(['0/0', '0/3', '1/0']);
  });

  it('takes the lowest note of a chord on a bass and moves a bass track an octave up on a guitar', () => {
    const chordOnBass = convertSong(guitar.data, { track: 0, instrument: 'bass4' });
    expect(chordOnBass.exercise.targets.some((t) => t.kind.type === 'chord')).toBe(false);
    const up = convertSong(bass.data, { track: 0, instrument: 'guitar' });
    expect(up.shift).toBe(12);
    expect(up.warnings.map((w) => w.kind)).toContain('shift');
    const first = up.exercise.targets[0].kind;
    expect(first).toMatchObject({ type: 'note', midi: 40 });
  });

  it('a bass of 4 strings on 5 strings keeps the positions', () => {
    const p = convertSong(bass.data, { track: 0, instrument: 'bass5' });
    expect(p.exercise.targets[0].kind).toMatchObject({ type: 'note', midi: 28, pos: { string: 1, fret: 0 } });
    expect(p.warnings.map((w) => w.kind)).toContain('strings');
  });
});

describe('a real .gp file', () => {
  it('survives the trip through alphaTab\'s own exporter and reader', () => {
    const bytes = exportGp(guitar.score);
    expect(bytes.length).toBeGreaterThan(500);
    // a .gp file is a zip
    expect(String.fromCharCode(bytes[0], bytes[1])).toBe('PK');
    const back = readFile(bytes);
    expect(back.data.title).toBe('Marea');
    expect(back.data.bars.length).toBe(guitar.data.bars.length);
    expect(back.data.tracks[0].tuning).toEqual(guitar.data.tracks[0].tuning);
    const a = convertSong(guitar.data, { track: 0, instrument: 'guitar' });
    const b = convertSong(back.data, { track: 0, instrument: 'guitar' });
    const sig = (p: SongPlan) => p.exercise.targets.map((t) => [t.kind.type, t.kind.type === 'note' ? t.kind.midi : t.kind.type === 'chord' ? t.kind.midis.join('+') : t.kind.type === 'technique' ? `${t.kind.technique}:${t.kind.path.join('>')}` : '', Math.round((t.beat ?? 0) * 100)]);
    expect(sig(b)).toEqual(sig(a));
  });

  it('keeps several tracks, tunings and the capo', () => {
    const back = readFile(exportGp(band.score));
    expect(back.data.tracks.map((t) => [t.name, t.stringed, t.percussion])).toEqual(band.data.tracks.map((t) => [t.name, t.stringed, t.percussion]));
    expect(back.data.tracks[3].capo).toBe(2);
    expect(back.data.tracks[2].tuning).toEqual([38, 45, 50, 55, 59, 64]);
  });
});

describe('the robot plays a converted song through the real detector', () => {
  const LOG = process.env.ROBOT_LOG === '1';
  const cases: [string, ReturnType<typeof readTex>, number, InstrumentId][] = [
    ['guitar riff on guitar', guitar, 0, 'guitar'],
    ['bass line on bass4', bass, 0, 'bass4'],
    ['bass line on bass5', bass, 0, 'bass5'],
  ];
  for (const [name, song, track, instrument] of cases) {
    it(`${name} scores over 95% and three stars`, () => {
      const plan = convertSong(song.data, { track, instrument });
      const run = runRobot(plan.exercise, { seed: 3 });
      if (LOG) console.log(`SONG ${name}: n=${plan.exercise.targets.length} acc=${run.summary.accuracy.toFixed(3)} clean=${run.summary.cleanliness.toFixed(3)} strays=${run.summary.strays} stars=${run.summary.stars}`);
      expect(run.summary.accuracy).toBeGreaterThan(0.95);
      expect(run.summary.stars).toBe(3);
    }, 60000);
  }

  it('half speed of a section keeps working (the windows widen with the gap)', () => {
    const plan = convertSong(guitar.data, { track: 0, instrument: 'guitar', fromBar: 3, toBar: 5, speed: 0.5 });
    const run = runRobot(plan.exercise, { seed: 3 });
    expect(run.summary.accuracy).toBeGreaterThan(0.95);
  }, 60000);

  it('a robot that plays wrong notes and skips some scores clearly lower', () => {
    const plan = convertSong(bass.data, { track: 0, instrument: 'bass4' });
    const perfect = runRobot(plan.exercise, { seed: 3 });
    const bad = runRobot(plan.exercise, { seed: 3, wrongRate: 0.3, skipRate: 0.2 });
    expect(bad.summary.accuracy).toBeLessThan(perfect.summary.accuracy - 0.3);
  }, 60000);
});
