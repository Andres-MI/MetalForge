/**
 * Adaptive speed of Concierto (pure). It is the same rule as every arcade of the project (`salto/pace.ts`): the level fixes a
 * base tempo, the game moves inside a band around it according to the recent accuracy, and losing a round restarts it slower.
 * Re-exported here so Concierto's rules read from one place.
 */
export { bpmRange, clampBpm, nextBpm, restartBpm, type BpmRange } from '../salto/pace';
