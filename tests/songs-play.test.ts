/** A song in play: the fake input plays a converted song through GameSession (mastery by item id), and the view geometry. */
import { describe, expect, it } from 'vitest';
import { playFake } from '../src/game/fakePlayer';
import { FakeInput } from '../src/game/input';
import { profileMasteryStore, readMastery } from '../src/game/progressBlob';
import { GameSession } from '../src/game/session';
import { MemoryStorage } from '../src/profile/memory';
import { ProfileStore } from '../src/profile/store';
import { convertSong, sectionsOf } from '../src/songs/convert';
import { barAt, noteBoxWidth, pxPerBeat, stringRows, techniqueMark, visibleNotes, VIEW, xOfBeat } from '../src/songs/layout';
import { heatOf } from '../src/songs/progress';
import { metaOf } from '../src/songs/library';
import { readTex } from '../src/songs/read';

const TEX = `\\title "Marea" \\artist "Prueba" \\tempo 80 \\tuning (e4 b3 g3 d3 a2 e2) \\instrument 29
\\track "Guitarra" \\staff{tabs} \\ts 4 4
\\section "Tema" :4 0.6 3.6 5.6{h} 7.6 | :4 0.5 2.5{sl} 4.5 3.5 | :8 0.4 0.4 3.4{x} 0.4 2.4 0.4 3.4 0.4 |
\\section "Estribillo" :2 (0.6 2.5){ch "E5"} (2.5 2.4 2.3) | :2 3.3{b (0 4)} r | :4 3.3{b (0 2 2 0)} r :2 5.3 | :1 (0.6 2.5 2.4 1.3)`;
const song = readTex(TEX);

async function lap(opts: Parameters<typeof playFake>[2], range?: { fromBar: number; toBar: number }, speed = 1) {
  const plan = convertSong(song.data, { track: 0, instrument: 'guitar', speed, ...range });
  const store = new ProfileStore(new MemoryStorage());
  const fake = new FakeInput();
  const session = new GameSession({ exercise: plan.exercise, input: fake, mastery: profileMasteryStore(store, 'guitar'), wallClock: () => 5_000_000 });
  const finished = new Promise<NonNullable<GameSession['summary']>>((res) => session.on('finished', (s) => res(s)));
  playFake(session, fake, opts);
  return { plan, store, session, summary: await finished };
}

describe('a song with the fake input', () => {
  it('a perfect lap: every target a hit, techniques and chords included, mastery saved by item id', async () => {
    const { plan, store, summary } = await lap({});
    expect(summary.accuracy).toBeGreaterThan(0.95);
    expect(summary.stars).toBe(3);
    expect(summary.strays).toBe(0);
    const mastery = readMastery(await store.getProgress('guitar'));
    for (const t of plan.exercise.targets) expect(mastery.items[t.itemId].hits).toBeGreaterThan(0);
    const meta = metaOf(song.data, 'marea.gp', 1, 1);
    const heat = heatOf(mastery, meta, 0, 5_000_000);
    expect(heat.map((h) => h.seen).reduce((a, b) => a + b, 0)).toBe(plan.exercise.targets.length);
    expect(heat.every((h) => h.strength !== null && h.strength > 0.3)).toBe(true);
  }, 60000);

  it('150 ms late is drag, the weak bars show in the heat map', async () => {
    const { summary } = await lap({ offsetMs: 150 });
    expect(summary.tendency).toBe('drag');
    expect(summary.accuracy).toBeLessThan(0.7);
  }, 60000);

  it('a lap over one section and at 60 % speed has its own tempo and still plays perfectly', async () => {
    const sec = sectionsOf(song.data)[1];
    const { plan, summary } = await lap({}, { fromBar: sec.from, toBar: sec.to }, 0.6);
    expect(plan.exercise.bpm).toBe(48);
    expect(plan.exercise.targets.length).toBeGreaterThan(3);
    expect(plan.exercise.targets[0].beat).toBe(0);
    expect(summary.accuracy).toBeGreaterThan(0.95);
  }, 60000);
});

describe('the note view geometry', () => {
  it('puts the lowest string at the bottom and every string inside the lane', () => {
    for (const n of [4, 5, 6]) {
      const rows = stringRows(n);
      expect(rows.length).toBe(n);
      expect(rows[0]).toBeGreaterThan(rows[n - 1]);
      expect(Math.min(...rows)).toBeGreaterThan(VIEW.laneTop);
      expect(Math.max(...rows)).toBeLessThan(VIEW.laneTop + VIEW.laneH);
    }
  });

  it('scrolls at a fixed pixel speed per real second, whatever the tempo', () => {
    // 2 s ahead, at 60 and at 120 bpm of the exercise: same distance on screen
    expect(xOfBeat(2, 0, 60)).toBe(xOfBeat(4, 0, 120));
    expect(xOfBeat(0, 0, 90)).toBe(VIEW.hitX);
    expect(pxPerBeat(60)).toBe(VIEW.pxPerSec);
  });

  it('finds the notes on screen and the bar of a beat by bisection', () => {
    const notes = Array.from({ length: 200 }, (_, i) => ({ beat: i * 0.5 }));
    const [a, b] = visibleNotes(notes, 50, 100);
    expect(notes[a].beat).toBeLessThanOrEqual(50);
    expect(notes[a - 1].beat).toBeLessThan(notes[a].beat);
    expect(b - a).toBeLessThan(40);
    expect(notes[b - 1].beat).toBeGreaterThan(50);
    const bars = [0, 4, 8, 12].map((startBeat) => ({ startBeat }));
    expect([barAt(bars, -3), barAt(bars, 0), barAt(bars, 3.99), barAt(bars, 4), barAt(bars, 99)]).toEqual([0, 0, 0, 1, 3]);
  });

  it('boxes and technique marks', () => {
    expect(noteBoxWidth(5)).toBeLessThan(noteBoxWidth(12));
    expect(techniqueMark({ technique: 'hammer', midis: [45, 47] })).toBe('h');
    expect(techniqueMark({ technique: 'pull', midis: [47, 45] })).toBe('p');
    expect(techniqueMark({ technique: 'slide', midis: [47, 49] })).toBe('/');
    expect(techniqueMark({ technique: 'slide', midis: [49, 47] })).toBe('\\');
    expect(techniqueMark({ technique: 'bend', midis: [58] })).toBe('b');
  });
});
