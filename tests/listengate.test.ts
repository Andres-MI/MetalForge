import { describe, expect, it } from 'vitest';
import type { DetectorEvent } from '../src/detection/detector';
import { earBpm, earPhrases, generateEar } from '../src/exercises';
import { phraseTiming, renderPhrase } from '../src/game/ear/phrase';
import { FakeInput, fakePluck } from '../src/game/input';
import { gateSound, ListenGate, LISTEN_TAIL } from '../src/game/listenGate';
import { GameSession } from '../src/game/session';

describe('ListenGate', () => {
  const onset = (time: number): DetectorEvent => ({ type: 'onset', time, rms: 0.3 });
  const note = (time: number, midi = 57): DetectorEvent => ({ type: 'note', time, emittedAt: time + 0.04, freq: 220, midi, clarity: 0.9 });

  it('is deaf from the start of the sound to its end plus the tail, and never outside', () => {
    const gate = new ListenGate();
    expect(gate.until).toBe(-Infinity);
    expect(gate.isDeaf(5)).toBe(false);
    const opens = gate.deafen(10, 2);
    expect(opens).toBeCloseTo(12 + LISTEN_TAIL, 9);
    expect(gate.until).toBeCloseTo(12.3, 9);
    expect(LISTEN_TAIL).toBeGreaterThanOrEqual(0.3);
    expect(gate.isDeaf(9.99)).toBe(false);
    expect(gate.isDeaf(10)).toBe(true);
    expect(gate.isDeaf(12.29)).toBe(true);
    expect(gate.isDeaf(12.31)).toBe(false);
  });

  it('the output latency delays the end: the sound reaches the microphone later', () => {
    const gate = new ListenGate();
    gate.deafen(0, 1, { latency: 0.12 });
    expect(gate.isDeaf(1.4)).toBe(true);
    expect(gate.isDeaf(1.43)).toBe(false);
    gate.clear();
    expect(gate.isDeaf(0.5)).toBe(false);
  });

  it('drops every event inside and counts the attacks it drops', () => {
    const gate = new ListenGate();
    gate.deafen(1, 1);
    const kept = gate.filter([onset(0.5), note(0.5), onset(1.5), note(1.5), onset(2.1), note(2.1), onset(3), note(3)]);
    expect(kept.map((e) => e.time)).toEqual([0.5, 0.5, 3, 3]);
    expect(gate.dropped).toBe(2);
    expect(new ListenGate().filter([onset(1)])).toHaveLength(1);
  });

  it('several sounds extend it; gateSound uses the clock and the output latency of the session', () => {
    const gate = new ListenGate();
    gate.deafen(0, 1);
    gate.deafen(0.8, 2);
    expect(gate.until).toBeCloseTo(2.8 + LISTEN_TAIL, 9);
    const listener = { gate: new ListenGate(), input: { now: () => 4, outputLatency: () => 0.1 } };
    expect(gateSound(listener, 1)).toBeCloseTo(5.1 + LISTEN_TAIL, 9);
    expect(listener.gate.isDeaf(4.5)).toBe(true);
    expect(listener.gate.isDeaf(5.5)).toBe(false);
  });
});

describe('a session does not judge what the game itself plays', () => {
  const setup = () => {
    const fake = new FakeInput();
    const exercise = generateEar({ instrument: 'guitar', level: 3, seed: 2, length: 4, phrases: 1 });
    const session = new GameSession({ exercise, input: fake, metronome: { on: false } });
    const seen: string[] = [];
    const heard: number[] = [];
    session.on('targetResolved', (r) => seen.push(r.judgement));
    session.on('wrongAttempt', () => seen.push('wrong'));
    session.on('heard', (e) => e.type === 'onset' && heard.push(e.time));
    session.start();
    fake.advance(0.5);
    const midis = exercise.targets.map((t) => (t.kind.type === 'note' ? t.kind.midi : 0));
    return { fake, session, seen, heard, midis };
  };

  it('a note played while the phrase sounds (and in its tail) counts for nothing: no result, no wrong note, no stray, no visual', () => {
    const { fake, session, seen, heard, midis } = setup();
    const opens = session.gate.deafen(fake.now(), 1.5);
    fake.inject(fakePluck(fake.now() + 0.2, midis[0]));
    fake.advance(0.5);
    expect(seen).toEqual([]);
    expect(session.gate.dropped).toBe(1);
    // Just inside the tail: still deaf.
    fake.inject(fakePluck(opens - 0.05, midis[0]));
    fake.advance(opens - fake.now() + 0.01);
    expect(seen).toEqual([]);
    expect(session.gate.dropped).toBe(2);
    expect(heard).toEqual([]);
    // After it, the same note is the first note of the phrase.
    fake.inject(fakePluck(fake.now() + 0.05, midis[0]));
    fake.advance(0.3);
    expect(seen).toEqual(['hit']);
    expect(heard).toHaveLength(1);
    expect(session.currentIndex).toBe(1);
  });

  it('a wrong note during the phrase is not a wrong attempt either, and the right sequence still works afterwards', () => {
    const { fake, session, seen, midis } = setup();
    const opens = session.gate.deafen(fake.now(), 1);
    fake.inject(fakePluck(fake.now() + 0.1, midis[0] + 1));
    fake.advance(opens - fake.now() + 0.05);
    expect(seen).toEqual([]);
    for (const m of midis) {
      fake.inject(fakePluck(fake.now() + 0.05, m));
      fake.advance(0.4);
    }
    expect(seen).toEqual(midis.map(() => 'hit'));
    expect(session.summary ?? null).toBeDefined();
  });
});

describe('phrase sound', () => {
  it('phrase timing: notes follow each other by their length in beats, the last one rings on', () => {
    const t = phraseTiming([{ midi: 57, beats: 1 }, { midi: 60, beats: 0.5 }, { midi: 62, beats: 2 }], 60);
    expect(t.starts[0]).toBeGreaterThan(0);
    expect(t.starts[1] - t.starts[0]).toBeCloseTo(1, 9);
    expect(t.starts[2] - t.starts[1]).toBeCloseTo(0.5, 9);
    expect(t.sound).toBeGreaterThan(t.starts[2] + 2);
    const fast = phraseTiming([{ midi: 57, beats: 1 }, { midi: 60, beats: 1 }], 120);
    expect(fast.starts[1] - fast.starts[0]).toBeCloseTo(0.5, 9);
  });

  it('renders a phrase of the exact length, not silent, and with the energy of every note', () => {
    const ex = generateEar({ instrument: 'guitar', level: 6, seed: 1, length: 4, phrases: 1 });
    const notes = earPhrases(ex)[0].notes.map((n) => ({ midi: n.midi, beats: n.beats }));
    const sr = 22050;
    const samples = renderPhrase(notes, earBpm(6, 'guitar'), sr);
    expect(samples.length).toBe(Math.ceil(phraseTiming(notes, earBpm(6, 'guitar')).sound * sr));
    const starts = phraseTiming(notes, earBpm(6, 'guitar')).starts;
    starts.forEach((s) => {
      let peak = 0;
      for (let i = Math.round(s * sr); i < Math.round((s + 0.1) * sr); i++) peak = Math.max(peak, Math.abs(samples[i]));
      expect(peak).toBeGreaterThan(0.01);
    });
  });
});

