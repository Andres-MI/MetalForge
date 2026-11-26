import { describe, expect, it } from 'vitest';
import { BendFollower, TechniqueTracker, type TrackReading } from '../src/detection/technique';
import { runTechniqueBench, type TechniqueKind, type TechniqueRow } from '../scripts/bench-lib';

/** Readings every 10 ms at a pitch curve (cents relative to `base`), for the pure tracker tests. */
function readings(base: number, curve: (t: number) => number | null, seconds: number, span = 0.03): TrackReading[] {
  const out: TrackReading[] = [];
  for (let t = 0; t < seconds; t += 0.01) {
    const c = curve(t);
    if (c !== null) out.push({ time: t, midi: base + c / 100, clarity: 0.95, span });
  }
  return out;
}

function run(rs: TrackReading[]) {
  const tr = new TechniqueTracker();
  return rs.flatMap((r) => tr.push(r, r.time + 0.02));
}

describe('TechniqueTracker (pure)', () => {
  it('reports a hammer-on and a pull-off as legato with their direction', () => {
    const up = run(readings(57, (t) => (t < 0.3 ? 0 : 200), 0.8));
    expect(up).toHaveLength(1);
    expect(up[0]).toMatchObject({ type: 'legato', from: 57, to: 59 });
    const down = run(readings(57, (t) => (t < 0.3 ? 0 : -300), 0.8));
    expect(down[0]).toMatchObject({ type: 'legato', from: 57, to: 54 });
  });

  it('reports a glissando as a slide, not as legato', () => {
    const ev = run(readings(57, (t) => (t < 0.2 ? 0 : t > 0.4 ? 300 : (t - 0.2) * 1500), 0.9));
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ type: 'slide', from: 57, to: 60 });
  });

  it('ignores vibrato and small drifts', () => {
    expect(run(readings(57, (t) => 20 * Math.sin(t * 35), 1.2))).toEqual([]);
    expect(run(readings(57, (t) => t * 10, 1.2))).toEqual([]);
  });

  it('forgets the note after a long silence', () => {
    const rs = [...readings(57, () => 0, 0.3), ...readings(57, () => 200, 0.3).map((r) => ({ ...r, time: r.time + 1.5 }))];
    expect(run(rs)).toEqual([]);
  });
});

describe('BendFollower (pure)', () => {
  const feed = (f: BendFollower, rs: TrackReading[]) => rs.forEach((r) => f.push(r));
  it('reaches a bend of a tone, with the error on arrival', () => {
    const f = new BendFollower({ cents: 200 });
    feed(f, readings(57, (t) => (t < 0.1 ? 0 : Math.min(205, (t - 0.1) * 800)), 0.8));
    expect(f.state).toBe('bent');
    expect(Math.abs(f.error!)).toBeLessThan(20);
  });
  it('does not accept half of it, nor an overshoot', () => {
    const half = new BendFollower({ cents: 200 });
    feed(half, readings(57, (t) => (t < 0.1 ? 0 : 100), 0.8));
    expect(half.done).toBe(false);
    const over = new BendFollower({ cents: 100 });
    feed(over, readings(57, (t) => (t < 0.1 ? 0 : 200), 0.8));
    expect(over.done).toBe(false);
    expect(over.peak).toBeGreaterThan(150);
  });
  it('waits for the release when asked', () => {
    const f = new BendFollower({ cents: 100, release: true });
    feed(f, readings(57, (t) => (t < 0.1 ? 0 : t < 0.5 ? 100 : 0), 0.4));
    expect(f.state).toBe('bent');
    expect(f.done).toBe(false);
    const g = new BendFollower({ cents: 100, release: true });
    feed(g, readings(57, (t) => (t < 0.1 ? 0 : t < 0.4 ? 100 : 0), 0.9));
    expect(g.done).toBe(true);
  });
});

/**
 * The detector bench for techniques (synthetic strings whose delay line changes while ringing). Thresholds from the plan:
 * more than 90 % of legato found with less than 10 % false ones, bends within 20 cents on arrival. Each number of this table
 * is reported by `npm run test:dsp`.
 */
describe('techniques bench (guitar, bass4, bass5)', () => {
  const { rows } = runTechniqueBench({ trials: 6 });
  const sum = (kinds: TechniqueKind[], pick: (r: TechniqueRow) => number) => rows.filter((r) => kinds.includes(r.kind)).reduce((a, r) => a + pick(r), 0);
  const total = (kinds: TechniqueKind[]) => sum(kinds, (r) => r.n);

  for (const instrument of ['guitar', 'bass4', 'bass5'] as const) {
    const mine = rows.filter((r) => r.instrument === instrument);
    const share = (kinds: TechniqueKind[]) => {
      const rs = mine.filter((r) => kinds.includes(r.kind));
      return rs.reduce((a, r) => a + r.found, 0) / rs.reduce((a, r) => a + r.n, 0);
    };
    it(`${instrument}: more than 90% of hammer-ons, pull-offs and legato series, with no extra attack`, () => {
      expect(share(['hammer', 'pull', 'series'])).toBeGreaterThan(0.9);
      expect(mine.filter((r) => ['hammer', 'pull', 'series'].includes(r.kind)).reduce((a, r) => a + r.attackWrong, 0)).toBe(0);
    });
    it(`${instrument}: slides of 2-5 frets are found`, () => {
      expect(share(['slide'])).toBeGreaterThanOrEqual(0.9);
    });
    it(`${instrument}: bends arrive within 20 cents`, () => {
      const bends = mine.filter((r) => r.kind === 'bend' || r.kind === 'bendRelease');
      expect(share(['bend', 'bendRelease'])).toBeGreaterThanOrEqual(0.9);
      for (const r of bends) expect(r.errP95).toBeLessThan(20);
    });
    it(`${instrument}: a bend that is let go comes back to the note`, () => {
      const r = mine.find((x) => x.kind === 'bendRelease')!;
      expect(r.released / r.n).toBeGreaterThanOrEqual(0.9);
    });
  }

  it('two picks in a row, a re-pick, vibrato and a plain note are almost never legato (< 10 % false)', () => {
    const traps: TechniqueKind[] = ['twoPicks', 'rePick', 'vibrato', 'plain'];
    expect(sum(traps, (r) => r.falseEvents) / total(traps)).toBeLessThan(0.1);
    // a second pick that is heard is two attacks; the attack detector is unchanged by tracking
    expect(sum(['rePick', 'vibrato', 'plain'], (r) => r.attackWrong)).toBeLessThanOrEqual(2);
  });
});
