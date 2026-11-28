/**
 * ListenGate: "the game is making sound, the microphone must not judge it". The game's own audio (a phrase of Eco, the
 * "hear the note" key H) comes out of the speakers and the microphone may pick it up; every detector event whose time
 * falls inside a gated interval is dropped by the session before the Judge, the visuals and the stray counter see it.
 *
 * Pure (no Web Audio) and on the context timeline, like the detector events. An interval runs from the moment the sound
 * is started to its end, plus the output latency (the sound reaches the microphone that much later) and a TAIL margin
 * (the last note keeps ringing and the speakers / room need a moment to fall silent).
 */
import type { DetectorEvent } from '../detection/detector';

/** Seconds the gate stays closed after the sound ends. */
export const LISTEN_TAIL = 0.3;

export interface Deafen {
  /** Output latency in seconds: when the sound reaches the microphone. Default 0. */
  latency?: number;
  /** Margin after the sound ends. Default `LISTEN_TAIL`. */
  tail?: number;
}

/** A sound of the game that the player plays over (a kick drum): only the events `match` accepts inside its span are dropped. */
export interface Echo {
  from: number;
  to: number;
  match: (e: DetectorEvent) => boolean;
}

export class ListenGate {
  private spans: { from: number; to: number }[] = [];
  private echoes: Echo[] = [];
  private _dropped = 0;
  private _echoed = 0;

  /** Attacks (onsets) dropped so far, for diagnostics and the browser hooks. */
  get dropped(): number {
    return this._dropped;
  }

  /** Events dropped because they were the echo of a sound the player plays over (the kick), for diagnostics and the browser hooks. */
  get echoed(): number {
    return this._echoed;
  }

  /** End of the last gated interval (-Infinity when none): from then on the player may play. */
  get until(): number {
    return this.spans.reduce((m, s) => Math.max(m, s.to), -Infinity);
  }

  /**
   * Closes the gate from `start` (context seconds) for `duration` seconds of sound. Returns the time it opens again.
   * Overlapping calls simply extend it.
   */
  deafen(start: number, duration: number, opts: Deafen = {}): number {
    const to = start + Math.max(0, duration) + Math.max(0, opts.latency ?? 0) + (opts.tail ?? LISTEN_TAIL);
    this.spans.push({ from: start, to });
    if (this.spans.length > 16) this.spans = this.spans.filter((s) => s.to >= to - 30);
    return to;
  }

  /**
   * Registers the sound of the game that the player plays AT THE SAME TIME (the kick drum of the bass games): unlike `deafen`
   * the gate stays open, and only the detector events `match` recognises as that sound (its own pitch) are dropped inside
   * [from, to]; the player's notes in the same beat go through. Several echoes may be registered (one per kick).
   */
  echo(from: number, to: number, match: (e: DetectorEvent) => boolean): void {
    this.echoes.push({ from, to, match });
    if (this.echoes.length > 200) this.echoes = this.echoes.slice(-100);
  }

  /** True when a sound of the game covers this context time. */
  isDeaf(time: number): boolean {
    return this.spans.some((s) => time >= s.from && time <= s.to);
  }

  /** True while the gate is closed at `now` (the game is still sounding). */
  isClosed(now: number): boolean {
    return this.isDeaf(now);
  }

  /** The events that happened outside every gated interval. Counts the attacks it drops. */
  filter(events: DetectorEvent[]): DetectorEvent[] {
    if (!this.spans.length && !this.echoes.length) return events;
    const kept: DetectorEvent[] = [];
    for (const e of events) {
      if (this.isDeaf(e.time)) {
        if (e.type === 'onset') this._dropped++;
      } else if (this.echoes.some((x) => e.time >= x.from && e.time <= x.to && x.match(e))) this._echoed++;
      else kept.push(e);
    }
    return kept;
  }

  clear(): void {
    this.spans = [];
    this.echoes = [];
  }
}

/** What a game needs to close the gate: its session (gate + input clock). */
export interface Listener {
  gate: ListenGate;
  input: { now(): number; outputLatency(): number };
}

/** Closes the session's gate from now for `duration` seconds of the game's own sound. Returns when it opens again. */
export function gateSound(who: Listener, duration: number): number {
  return who.gate.deafen(who.input.now(), duration, { latency: who.input.outputLatency() });
}
