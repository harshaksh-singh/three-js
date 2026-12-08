import { Ball } from './ball';
import type { Membrane } from './membrane';
import type { RAPIER } from './physics';

/** What the person at the keyboard wants, sampled once per simulation step. */
export interface PlayerInput {
  /** Desired direction of travel in world space. Length above 1 is clamped. */
  moveX: number;
  moveZ: number;
  jump: boolean;
  stomp: boolean;
  anchor: boolean;
}

export function noInput(): PlayerInput {
  return { moveX: 0, moveZ: 0, jump: false, stomp: false, anchor: false };
}

export const PLAYER = {
  radius: 0.6,
  mass: 60,
  /** Mass while anchored. The extra weight is what deepens the dent. */
  anchoredMass: 120,
  /** Top rolling speed in m/s. Kept below the 9 m/s wave speed of rubber. */
  speed: 6,
  anchoredSpeed: 2.2,
  /** Speed multiplier while a stomp is being charged. */
  chargingSlowdown: 0.45,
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
  /** Upward speed gained from a jump, m/s. */
  jumpSpeed: 5.6,
  /**
   * Steps over which a jump pushes off. Spreading the push out gives the
   * floor time to carry it away as a wave; a single-step kick would pour all
   * of it into the few kilograms of membrane directly under the ball.
   */
  jumpPushSteps: 12,
  /** Radius of the patch of floor a jump pushes against, in metres. */
  jumpFootprint: 1.1,
  /** Seconds of holding for a full stomp. */
  chargeTime: 1,
  /**
   * Downward impulse of a stomp in N*s, from a tap to a full charge. It is a
   * fixed kick, not a fixed speed, so an anchored ball stomps no harder.
   */
  slamImpulse: { min: 150, max: 620 },
  /** Downward speed of a stomp started in the air, m/s. */
  diveSpeed: 9,
  /** A jump or stomp still counts this many steps after leaving the surface. */
  graceSteps: 8,
  /** A jump pressed this many steps before landing still fires on landing. */
  bufferSteps: 10,
  /** Steps before another jump is allowed. */
  jumpCooldown: 30,
};

/**
 * The Weight: the ball the player steers.
 *
 * Every verb works through physics the rest of the game shares. Rolling and
 * anchoring change the load on the membrane. A jump pushes the ball up and the
 * membrane down by the same amount. A stomp only drives the ball downwards;
 * the wave it makes is whatever the contact with the surface turns that into.
 */
export class Player {
  readonly ball: Ball;
  /** How far a stomp is charged, 0 to 1. */
  charge = 0;
  anchored = false;

  private jumpWasHeld = false;
  private stompWasHeld = false;
  private jumpBuffer = 0;
  private jumpCooldown = 0;
  private pushSteps = 0;
  private dived = false;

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
  update(input: PlayerInput, membrane: Membrane, dt: number): void {
    const ball = this.ball;
    // Just after leaving the surface still counts, so a press a moment late is not lost.
    const supported = ball.airSteps <= PLAYER.graceSteps;

    // Weight only changes while the ball is on the floor. Getting heavier in
    // mid-air would hand it momentum it never earned.
    if (input.anchor !== this.anchored && supported) {
      this.anchored = input.anchor;
      ball.setMass(this.anchored ? PLAYER.anchoredMass : PLAYER.mass);
    }

    this.steer(input);

    if (this.jumpCooldown > 0) this.jumpCooldown--;
    if (input.jump && !this.jumpWasHeld) this.jumpBuffer = PLAYER.bufferSteps;
    if (this.jumpBuffer > 0) {
      this.jumpBuffer--;
      if (supported && !this.anchored && this.jumpCooldown === 0) this.startJump();
    }
    if (this.pushSteps > 0) this.pushOff(membrane, dt);

    if (ball.grounded) this.dived = false;

    if (input.stomp) {
      const pressedInAir = !this.stompWasHeld && ball.airSteps > PLAYER.graceSteps;
      if (pressedInAir && !this.dived) {
        this.dive();
      } else if (ball.airSteps <= PLAYER.graceSteps) {
        this.charge = Math.min(1, this.charge + dt / PLAYER.chargeTime);
      }
    } else {
      if (this.stompWasHeld && this.charge > 0 && ball.airSteps <= PLAYER.graceSteps) this.slam();
      this.charge = 0;
    }

    this.jumpWasHeld = input.jump;
    this.stompWasHeld = input.stomp;
  }

  /** Forgets everything in progress. Used when the ball is put back on the arena. */
  clear(): void {
    this.charge = 0;
    this.jumpBuffer = 0;
    this.jumpCooldown = 0;
    this.pushSteps = 0;
    this.dived = false;
    this.jumpWasHeld = false;
    this.stompWasHeld = false;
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

    let top = this.anchored ? PLAYER.anchoredSpeed : PLAYER.speed;
    if (this.charge > 0) top *= PLAYER.chargingSlowdown;

    let ax = (mx * top - ball.vx) / PLAYER.response;
    let az = (mz * top - ball.vz) / PLAYER.response;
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

  private startJump(): void {
    this.pushSteps = PLAYER.jumpPushSteps;
    this.jumpBuffer = 0;
    this.jumpCooldown = PLAYER.jumpCooldown;
  }

  /** One step of a jump: the ball is pushed up and the floor is pushed down just as hard. */
  private pushOff(membrane: Membrane, dt: number): void {
    const ball = this.ball;
    const force = (PLAYER.mass * PLAYER.jumpSpeed) / (PLAYER.jumpPushSteps * dt);
    ball.fy += force;
    membrane.applyForce(ball.x, ball.z, -force, PLAYER.jumpFootprint);
    this.pushSteps--;
  }

  /** Drives the ball into the surface. The membrane only feels it through contact. */
  private slam(): void {
    const { min, max } = PLAYER.slamImpulse;
    this.ball.kick(0, -(min + (max - min) * this.charge), 0);
  }

  /** A stomp begun in mid-air: stop rising and plunge. */
  private dive(): void {
    const ball = this.ball;
    const target = Math.min(ball.vy, 0) - PLAYER.diveSpeed;
    ball.kick(0, (target - ball.vy) * ball.mass, 0);
    this.dived = true;
  }
}
