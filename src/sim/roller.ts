import { Ball } from './ball';
import { GRAVITY, SIM_HZ } from './constants';
import type { RAPIER } from './physics';

export const ROLLER = {
  radius: 0.45,
  mass: 25,
  /** Speed it tries to hold while chasing, m/s. Slower than the player. */
  speed: 3.4,
  /**
   * Strongest push it can give itself, m/s^2. Weak on purpose: on a slope
   * steeper than about one in two, gravity wins and the Roller slides
   * downhill whatever it wants.
   */
  accel: 5,
  /** Seconds to close most of the gap between current and wanted velocity. */
  response: 0.25,
  /** Height above the floor it is dropped in from, in metres. */
  dropHeight: 1.5,
  /**
   * How hard the floor may hit it, in multiples of its own weight, before it
   * breaks. Resting is 1. A full stomp delivers about 3 at four metres, so
   * that is roughly the reach of a one-hit kill; further out it takes two
   * waves arriving together.
   */
  breakingLoad: 3,
  /** Share of each new reading blended into the load, so one noisy step cannot break it. */
  loadSmoothing: 0.5,
  /** Steps after dropping in during which it cannot break. Covers its own landing. */
  armingSteps: Math.round(1.5 * SIM_HZ),
};

/**
 * The simplest enemy: it rolls straight at the player and tries to shove it
 * off the arena. It does not look at the floor at all, so dents pull it in
 * and waves toss it about; it only steers while it has the surface under it.
 */
export class Roller {
  readonly ball: Ball;
  /** How hard the floor is pushing on it, in multiples of its weight, smoothed over a few steps. */
  load = 1;
  /** Set once the floor has hit it too hard. The simulation removes it at the end of the step. */
  broken = false;

  private age = 0;

  constructor(world: RAPIER.World, x: number, y: number, z: number) {
    this.ball = new Ball(world, {
      radius: ROLLER.radius,
      mass: ROLLER.mass,
      x,
      y,
      z,
      restitution: 0.6,
    });
  }

  /** Call once per step, before contacts are worked out. */
  update(target: Ball): void {
    const ball = this.ball;
    if (!ball.grounded) return;

    const dx = target.x - ball.x;
    const dz = target.z - ball.z;
    const distance = Math.hypot(dx, dz);
    if (distance < 1e-3) return;

    let ax = ((dx / distance) * ROLLER.speed - ball.vx) / ROLLER.response;
    let az = ((dz / distance) * ROLLER.speed - ball.vz) / ROLLER.response;
    const wanted = Math.hypot(ax, az);
    if (wanted > ROLLER.accel) {
      ax *= ROLLER.accel / wanted;
      az *= ROLLER.accel / wanted;
    }

    ball.fx += ax * ball.mass;
    ball.fz += az * ball.mass;
  }

  /**
   * Reads the push of the floor and breaks if it is too much. The reading is
   * the real contact force, so anything that makes the surface hit harder
   * counts: a closer stomp, a bigger one, or two waves meeting underneath.
   * Call after contacts are worked out.
   */
  feel(): void {
    const weights = this.ball.support / (this.ball.mass * GRAVITY);
    this.load += (weights - this.load) * ROLLER.loadSmoothing;
    this.age++;
    if (this.age > ROLLER.armingSteps && this.load > ROLLER.breakingLoad) this.broken = true;
  }
}
