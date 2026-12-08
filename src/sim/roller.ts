import { Enemy, type EnemyTuning } from './enemy';

export const ROLLER: EnemyTuning = {
  radius: 0.45,
  mass: 36,
  restitution: 0.6,
  speed: 3.4,
  accel: 5,
  response: 0.25,
  // A full stomp delivers 2.8 to 3.5 between two and four metres and about
  // 2.2 at six, so this makes a one-hit kill dependable out to four metres or
  // so. Further out it takes two waves arriving together.
  breakingLoad: 2.6,
  // It winds up from outside the reach of a stomp, so standing still and
  // stomping does not stop the ram. The player has to deal with it.
  ramRange: 5.2,
  ramWindup: 0.6,
  ramSpeed: 14,
  ramTime: 0.6,
  ramRecover: 1.1,
  stagger: 0.9,
};

/**
 * The simplest enemy: it rolls straight at the player and rams. It does not
 * look at the floor at all.
 */
export class Roller extends Enemy {
  readonly kind = 'roller';
}
