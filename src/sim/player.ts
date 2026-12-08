import { Ball } from './ball';
import type { RAPIER } from './physics';

/** What the person at the keyboard wants, sampled once per simulation step. */
export interface PlayerInput {
  /** Desired direction of travel in world space. Length above 1 is clamped. */
  moveX: number;
  moveZ: number;
}

export function noInput(): PlayerInput {
  return { moveX: 0, moveZ: 0 };
}

export const PLAYER = {
  radius: 0.6,
  mass: 60,
  /** Top rolling speed in m/s. Kept below the 9 m/s wave speed of rubber. */
  speed: 6,
  /** Seconds to close most of the gap between current and wanted velocity. */
  response: 0.1,
  /** Strongest acceleration the ball can give itself on the ground and in the air, m/s^2. */
  accel: 26,
  airAccel: 6,
  /**
   * Strongest braking with no input, m/s^2. Deliberately weak: the ball holds
   * its place on a gentle slope but a steep wave face still carries it off.
   */
  idleBrake: 9,
};

/**
 * The Weight: the ball the player steers. Its weight alone shapes the floor;
 * wherever it rolls, the membrane sags under it.
 */
export class Player {
  readonly ball: Ball;

  constructor(world: RAPIER.World, x: number, z: number) {
    this.ball = new Ball(world, {
      radius: PLAYER.radius,
      mass: PLAYER.mass,
      x,
      y: PLAYER.radius,
      z,
      restitution: 0.4,
    });
  }

  /** Call once per step, before contacts are worked out. */
  update(input: PlayerInput): void {
    this.steer(input);
  }

  private steer(input: PlayerInput): void {
    const ball = this.ball;
    let mx = input.moveX;
    let mz = input.moveZ;
    const length = Math.hypot(mx, mz);
    if (length > 1) {
      mx /= length;
      mz /= length;
    }

    // In the air there is nothing to brake against, so letting go changes nothing.
    if (!ball.grounded && length === 0) return;

    let ax = (mx * PLAYER.speed - ball.vx) / PLAYER.response;
    let az = (mz * PLAYER.speed - ball.vz) / PLAYER.response;
    let limit = PLAYER.airAccel;
    if (ball.grounded) limit = length > 0 ? PLAYER.accel : PLAYER.idleBrake;
    const wanted = Math.hypot(ax, az);
    if (wanted > limit) {
      ax *= limit / wanted;
      az *= limit / wanted;
    }

    ball.fx += ax * ball.mass;
    ball.fz += az * ball.mass;
  }
}
