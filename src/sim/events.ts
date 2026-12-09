import type { EnemyKind } from './enemy';

/** What happened in a step, for sound and effects. Nothing in the simulation reads these. */
export type SimEvent =
  /** `strength` is the charge, 0 to 1. */
  | { type: 'slam'; x: number; z: number; strength: number }
  | { type: 'jump'; x: number; z: number }
  | { type: 'dive'; x: number; z: number }
  /** `strength` grows with the speed of impact, 0 to 1. */
  | { type: 'land'; x: number; z: number; strength: number }
  | { type: 'anchor'; x: number; z: number; on: boolean }
  | { type: 'hit'; x: number; z: number }
  /** A ram landed on a player who was anchored, and did nothing. */
  | { type: 'block'; x: number; z: number }
  | { type: 'fall'; x: number; z: number }
  | { type: 'spawn'; x: number; z: number; kind: EnemyKind }
  | { type: 'windup'; x: number; z: number; kind: EnemyKind }
  | { type: 'dash'; x: number; z: number; kind: EnemyKind }
  | { type: 'hop'; x: number; z: number; kind: EnemyKind }
  /** Lost a plate but is still standing. */
  | { type: 'crack'; x: number; z: number; kind: EnemyKind }
  | { type: 'shatter'; x: number; z: number; kind: EnemyKind }
  | { type: 'ringout'; x: number; z: number; kind: EnemyKind }
  /** A ram turned back by a fresh anchor. */
  | { type: 'parry'; x: number; z: number; kind: EnemyKind }
  /** One shockwave has now taken `count` enemies, two or more. */
  | { type: 'chain'; x: number; z: number; count: number }
  /** A boss knocked a hole in the rim, centred here. A `tear` for the same nodes follows. */
  | { type: 'breach'; x: number; z: number }
  /** Floor tore away. One per step, placed at the middle of everything that step lost. */
  | { type: 'tear'; x: number; z: number };

export type SimEventType = SimEvent['type'];

/** Cap for when nobody is collecting. Oldest are dropped first. */
export const EVENT_LIMIT = 256;
