/**
 * Concierto's rules, pure (no Phaser, no audio): what is at stake on top of the Judge's verdicts.
 *
 * A RUN is `ROUNDS` songs. Each song is one timed strumming Exercise judged by the shared Judge; this module turns each verdict
 * into score, combo and the CROWD'S ENERGY (0..100), and decides what comes next:
 *   - song completed -> next song, tempo adapted to the recent accuracy (`nextBpm`);
 *   - the crowd leaves (energy 0) -> the SAME song again, slower (`restartBpm`), crowd back to its starting energy; never back to
 *     the menu;
 *   - last song completed, or more than `MAX_RESTARTS` retries -> the run is over (results scene).
 *
 * The venue grows with the energy: garage -> bar -> hall -> stadium (`stageOf`).
 *
 * Verdict -> outcome (a stroke is one target; the FIRST stroke of each chord is also judged on the chord):
 *   hit                         on time        +100 x multiplier, energy +HIT_ENERGY, combo +1
 *   early/late                  off the beat   +40 x multiplier, energy +CLUMSY_ENERGY, combo halved
 *   miss/wrong                  dropped        energy -MISS_ENERGY (-WRONG_ENERGY), combo 0
 *   any stroke over a missed chord (`offChord`)  muffled   nothing: no points, no energy, the combo stays where it is
 *   clean chord change (lights) a HIT on the first stroke of a chord that differs from the one before, with a clean chord:
 *                               +LIGHTS_POINTS x multiplier and the lights go off: energy +LIGHTS_ENERGY
 * Cleanliness beats speed: the multiplier (x1..x5, +1 every 5 clean strokes in a row) only grows with clean strokes, and
 * the tempo never multiplies points. Down/up is not scored (audio cannot tell them apart).
 */
import type { Judgement } from '../../model/exercise';
import { comboMultiplier } from '../salto/state';
import { nextBpm, restartBpm } from './pace';

export { comboMultiplier };

export const MAX_ENERGY = 100;
export const START_ENERGY = 40;
export const ROUNDS = 3;
export const MAX_RESTARTS = 3;
export const CLEAN_POINTS = 100;
export const CLUMSY_POINTS = 40;
export const LIGHTS_POINTS = 150;
export const FLAWLESS_BONUS = 500;
export const HIT_ENERGY = 3;
export const CLUMSY_ENERGY = 1;
export const LIGHTS_ENERGY = 6;
export const MISS_ENERGY = 7;
export const WRONG_ENERGY = 8;

export type StageId = 'garage' | 'bar' | 'hall' | 'stadium';

/** Venues in order with the energy they open at. */
export const STAGES: { id: StageId; from: number; label: string }[] = [
  { id: 'garage', from: 0, label: 'GARAJE' },
  { id: 'bar', from: 30, label: 'BAR' },
  { id: 'hall', from: 55, label: 'SALA' },
  { id: 'stadium', from: 80, label: 'ESTADIO' },
];

export function stageIndex(energy: number): number {
  let s = 0;
  STAGES.forEach((st, i) => {
    if (energy >= st.from) s = i;
  });
  return s;
}

export function stageOf(energy: number): StageId {
  return STAGES[stageIndex(energy)].id;
}

export type Outcome = 'clean' | 'clumsy' | 'dropped' | 'lights' | 'muffled';

export interface StrokeInfo {
  /** The first stroke of a chord segment (the chord is judged on it). */
  chordStroke?: boolean;
  /** That chord is not the one before it. */
  change?: boolean;
  /** The spectral check found it clean (guitar) / bass notes need no check: the caller passes true when the root note was a hit. */
  clean?: boolean;
  /**
   * The chord of this stroke's segment was missed or wrong (guitar: the other strokes are only judged on time, so they must not
   * pay for a chord that was not played). Such a stroke scores nothing, adds no energy and does not touch the combo.
   */
  offChord?: boolean;
}

export interface Resolution {
  outcome: Outcome;
  points: number;
  energyDelta: number;
  /** The change was clean: the lights go off. */
  lights: boolean;
  /** This verdict emptied the venue: the caller must abandon the song and call `failRound()`. */
  roundFailed: boolean;
  /** Stage index before and after (the venue grew or shrank when they differ). */
  stageFrom: number;
  stageTo: number;
}

export interface RoundPlan {
  round: number;
  bpm: number;
  retry: boolean;
  attempt: number;
  countInBeats: number;
}

export interface RoundEnd {
  accuracy: number;
  bonus: number;
  over: boolean;
  bpm: number;
}

export interface RoundFail {
  over: boolean;
  bpm: number;
}

export class ConciertoRun {
  readonly baseBpm: number;
  bpm: number;
  round = 1;
  attempt = 1;
  restarts = 0;
  energy = START_ENERGY;
  score = 0;
  combo = 0;
  bestCombo = 0;
  /** Clean chord changes (lights) in the whole run and the highest venue reached (index into STAGES). */
  lights = 0;
  peakStage = stageIndex(START_ENERGY);
  over = false;
  recentAccuracy: number | null = null;
  private retry = false;
  private clean = 0;
  private clumsy = 0;
  private failed = 0;

  constructor(baseBpm: number) {
    this.baseBpm = baseBpm;
    this.bpm = baseBpm;
  }

  get multiplier(): number {
    return comboMultiplier(this.combo);
  }

  get stage(): StageId {
    return stageOf(this.energy);
  }

  get stageNumber(): number {
    return stageIndex(this.energy);
  }

  plan(): RoundPlan {
    return { round: this.round, bpm: this.bpm, retry: this.retry, attempt: this.attempt, countInBeats: 4 };
  }

  /** Applies the Judge's verdict for one stroke. */
  resolve(judgement: Judgement, info: StrokeInfo = {}): Resolution {
    const stageFrom = this.stageNumber;
    const done = (outcome: Outcome, points: number, delta: number, lights = false): Resolution => {
      this.energy = Math.max(0, Math.min(MAX_ENERGY, this.energy + delta));
      this.peakStage = Math.max(this.peakStage, this.stageNumber);
      const roundFailed = this.energy <= 0;
      return { outcome, points, energyDelta: delta, lights, roundFailed, stageFrom, stageTo: this.stageNumber };
    };
    if (this.over) return { outcome: 'dropped', points: 0, energyDelta: 0, lights: false, roundFailed: false, stageFrom, stageTo: stageFrom };
    if (info.offChord && (judgement === 'hit' || judgement === 'early' || judgement === 'late')) {
      this.failed++;
      return done('muffled', 0, 0);
    }
    if (judgement === 'hit') {
      const points = CLEAN_POINTS * this.multiplier;
      // Lights: a clean chord right after a change of chord (guitar: spectral cleanliness; bass: the root was a hit).
      const lights = !!info.chordStroke && !!info.change && !!info.clean;
      this.combo++;
      this.bestCombo = Math.max(this.bestCombo, this.combo);
      this.clean++;
      const bonus = lights ? LIGHTS_POINTS * this.multiplier : 0;
      this.score += points + bonus;
      if (lights) this.lights++;
      return done(lights ? 'lights' : 'clean', points + bonus, HIT_ENERGY + (lights ? LIGHTS_ENERGY : 0), lights);
    }
    if (judgement === 'early' || judgement === 'late') {
      const points = CLUMSY_POINTS * this.multiplier;
      this.combo = Math.floor(this.combo / 2);
      this.score += points;
      this.clumsy++;
      return done('clumsy', points, CLUMSY_ENERGY);
    }
    this.combo = 0;
    this.failed++;
    return done('dropped', 0, -(judgement === 'wrong' ? WRONG_ENERGY : MISS_ENERGY));
  }

  /** The song's exercise finished with the crowd still there. */
  completeRound(): RoundEnd {
    const total = this.clean + this.clumsy + this.failed;
    const accuracy = total ? (this.clean + 0.5 * this.clumsy) / total : 0;
    const bonus = total > 0 && this.clean === total ? FLAWLESS_BONUS * this.round : 0;
    this.score += bonus;
    this.recentAccuracy = this.recentAccuracy === null ? accuracy : 0.6 * accuracy + 0.4 * this.recentAccuracy;
    this.resetRound();
    this.retry = false;
    if (this.round >= ROUNDS) {
      this.over = true;
      return { accuracy, bonus, over: true, bpm: this.bpm };
    }
    this.bpm = nextBpm(this.bpm, this.recentAccuracy, this.baseBpm);
    this.round++;
    this.attempt++;
    return { accuracy, bonus, over: false, bpm: this.bpm };
  }

  /** The crowd left: same song again, slower, the crowd back at its starting energy. Over when the retries ran out. */
  failRound(): RoundFail {
    this.resetRound();
    this.combo = 0;
    if (this.restarts >= MAX_RESTARTS) {
      this.over = true;
      return { over: true, bpm: this.bpm };
    }
    this.restarts++;
    this.attempt++;
    this.retry = true;
    this.energy = START_ENERGY;
    this.bpm = restartBpm(this.bpm, this.baseBpm);
    return { over: false, bpm: this.bpm };
  }

  private resetRound(): void {
    this.clean = this.clumsy = this.failed = 0;
  }
}
