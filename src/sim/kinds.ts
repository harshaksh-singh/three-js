import type { EnemyKind, EnemyTuning } from './enemy';
import { HOP, type HopTuning } from './hopper';

// Winds up from outside a stomp's reach, so standing still and stomping does not stop it.
export const ROLLER: EnemyTuning = {
  radius: 0.45,
  mass: 36,
  restitution: 0.6,
  speed: 4,
  accel: 6,
  response: 0.25,
  // Measured peak loads on a Roller, lowest to highest over different timings:
  //   full stomp  2.9-3.9 within 2 m, 2.7-3.0 at 3 m, 2.4-2.7 at 4.6 m, 2.1-2.5 at 6 m
  //   half stomp  2.5-3.2 within 2 m, 1.8-2.2 at 3 m, under 1.9 beyond
  //   jump        4.1-6.3 within 2 m, under 2.6 beyond
  //   tap         never above 2.0
  // So this limit makes a full stomp dependable out to four and a half
  // metres, and a half stomp or a jump only up close. Later rounds raise it,
  // which pulls that reach in.
  breakingLoad: 2.3,
  plates: 1,
  guard: 0,
  ramRange: 5.2,
  ramWindup: 0.5,
  ramSpeed: 14,
  ramTime: 0.6,
  ramRecover: 0.9,
  stagger: 0.9,
};

export const HOPPER: EnemyTuning = {
  radius: 0.4,
  mass: 15,
  restitution: 0.6,
  speed: 3.2,
  accel: 6,
  response: 0.25,
  breakingLoad: 2.3,
  plates: 1,
  guard: 0,
  ramRange: 4.8,
  ramWindup: 0.6,
  ramSpeed: 11,
  ramTime: 0.6,
  ramRecover: 1.1,
  stagger: 0.7,
};

export const BRUTE: EnemyTuning = {
  radius: 0.65,
  mass: 55,
  restitution: 0.5,
  speed: 2.8,
  accel: 5,
  response: 0.3,
  // Bigger balls feel a wave less sharply than small ones, so their limits
  // are lower. A full stomp reads 2.0 to 3.0 on a Brute out to four and a
  // half metres; a tap never passes 1.9.
  breakingLoad: 1.95,
  plates: 2,
  guard: 0.7,
  ramRange: 5.5,
  ramWindup: 0.75,
  ramSpeed: 13,
  ramTime: 0.7,
  ramRecover: 1.2,
  stagger: 1,
};

// One stomp is never enough for it: it breaks into Mites, which cannot be hurt until they
// have landed and gathered themselves.
export const SPLITTER: EnemyTuning = {
  radius: 0.55,
  mass: 45,
  restitution: 0.5,
  speed: 3.2,
  accel: 5.5,
  response: 0.28,
  // A full stomp reads 2.8 to 3.3 on it out to four and a half metres and 2.2 at six; a
  // half stomp passes 2.1 only up close, and a tap never does.
  breakingLoad: 2.1,
  plates: 1,
  guard: 0,
  ramRange: 5.2,
  ramWindup: 0.65,
  ramSpeed: 12.5,
  ramTime: 0.65,
  ramRecover: 1.1,
  stagger: 0.9,
};

// Too light to knock the player far on its own. Three at once are another matter.
export const MITE: EnemyTuning = {
  radius: 0.3,
  mass: 12,
  restitution: 0.6,
  speed: 5,
  accel: 8,
  response: 0.2,
  // So light that the floor throws it about: a full stomp reads 4 to 10 anywhere in reach,
  // a half stomp 3.3 to 6.3 within three metres and 2.4 beyond, a tap 2.2 beside the
  // player. This limit leaves a half stomp good for about three metres.
  breakingLoad: 2.6,
  plates: 1,
  guard: 0,
  ramRange: 3.6,
  ramWindup: 0.4,
  ramSpeed: 12,
  ramTime: 0.45,
  ramRecover: 0.8,
  stagger: 0.45,
};

// Only moderately bigger than a Brute on purpose: a very large or heavy ball averages out
// the waves under it, and a stomp then reads no stronger than its own rolling.
export const WARDEN: EnemyTuning = {
  radius: 0.85,
  mass: 60,
  restitution: 0.4,
  speed: 2.4,
  accel: 4,
  response: 0.35,
  // A full stomp reads 2.0 to 2.6 on it out to four and a half metres; a tap
  // never passes 1.9.
  breakingLoad: 1.95,
  plates: 6,
  guard: 1.4,
  ramRange: 7,
  ramWindup: 1,
  ramSpeed: 14,
  ramTime: 0.9,
  ramRecover: 1.6,
  stagger: 1.1,
};

// Rams like the Warden and jumps waves like a Hopper.
export const TYRANT: EnemyTuning = {
  radius: 0.95,
  mass: 65,
  restitution: 0.4,
  speed: 3,
  accel: 5,
  response: 0.3,
  // A full stomp reads 2.0 to 2.4 on it out to six metres; a tap never passes 1.7.
  breakingLoad: 1.9,
  plates: 9,
  guard: 1.2,
  ramRange: 7.5,
  ramWindup: 0.85,
  ramSpeed: 14,
  ramTime: 0.9,
  ramRecover: 1.4,
  stagger: 1.2,
};

export const TYRANT_HOP: HopTuning = {
  speed: 4.2,
  senseRadius: 2.8,
  sensePoints: 8,
  trigger: 1.2,
  footprint: 1.4,
  pushSteps: 10,
  cooldown: 2.2,
  settle: 0.6,
};

export const TUNING: Record<EnemyKind, EnemyTuning> = {
  roller: ROLLER,
  hopper: HOPPER,
  brute: BRUTE,
  splitter: SPLITTER,
  mite: MITE,
  warden: WARDEN,
  tyrant: TYRANT,
};

export const HOPS: Partial<Record<EnemyKind, HopTuning>> = {
  hopper: HOP,
  tyrant: TYRANT_HOP,
};

/** What a kind leaves behind when it is broken. Knocked off the arena, it leaves nothing. */
export const SPLITS: Partial<Record<EnemyKind, { into: EnemyKind; count: number }>> = {
  splitter: { into: 'mite', count: 3 },
};

/**
 * Plates left at which a boss knocks a hole in the rim. The arena gets more dangerous for
 * both sides as the fight goes on.
 */
export const BREACHES: Partial<Record<EnemyKind, readonly number[]>> = {
  warden: [3],
  tyrant: [6, 3],
};

/** Metres. */
export const BREACH_RADIUS = 1.3;

export function isBoss(kind: EnemyKind): boolean {
  return kind === 'warden' || kind === 'tyrant';
}
