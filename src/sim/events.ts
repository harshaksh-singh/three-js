import type { EnemyKind } from './enemy';

/**
 * Something that happened during a simulation step that the outside world
 * may want to react to, with sound or effects. The simulation only reports;
 * it never depends on anyone listening.
 */
export type SimEvent =
  /** The player released a stomp. `strength` is the charge, 0 to 1. */
  | { type: 'slam'; x: number; z: number; strength: number }
  | { type: 'jump'; x: number; z: number }
  /** The player dived in mid-air. */
  | { type: 'dive'; x: number; z: number }
  /** The player came down after a flight. `strength` grows with the speed of impact, 0 to 1. */
  | { type: 'land'; x: number; z: number; strength: number }
  | { type: 'anchor'; x: number; z: number; on: boolean }
  /** A ram connected with the player. */
  | { type: 'hit'; x: number; z: number }
  /** The player went over the edge. */
  | { type: 'fall'; x: number; z: number }
  | { type: 'spawn'; x: number; z: number; kind: EnemyKind }
  /** An enemy began winding up a ram. */
  | { type: 'windup'; x: number; z: number; kind: EnemyKind }
  | { type: 'dash'; x: number; z: number; kind: EnemyKind }
  | { type: 'hop'; x: number; z: number; kind: EnemyKind }
  /** An enemy lost a plate but is still standing. */
  | { type: 'crack'; x: number; z: number; kind: EnemyKind }
  | { type: 'shatter'; x: number; z: number; kind: EnemyKind }
  | { type: 'ringout'; x: number; z: number; kind: EnemyKind };

export type SimEventType = SimEvent['type'];

/** Most events kept if nobody is collecting them. Older ones are dropped first. */
export const EVENT_LIMIT = 256;
