import { Ball } from './ball';
import { SIM_HZ } from './constants';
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

/** Something the player did this step that is worth reporting. */
export type PlayerCue =
  | { type: 'slam'; strength: number }
  | { type: 'jump' }
  | { type: 'dive' }
  | { type: 'land'; strength: number }
  | { type: 'anchor'; on: boolean }
  | { type: 'hit' };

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
  /** Steps off the floor after which coming down counts as a landing that makes a wave. */
  flightSteps: 20,
  /** Seconds after being put back on the arena during which rams cannot stagger the ball. */
  respawnShield: 2,
  /**
   * Stomps and dives draw on a reserve of energy, from 0 to 1, so they have
   * to be spent with some thought. A tap costs `stompBase`, a full charge
   * costs `stompBase + stompPerCharge`, and the reserve refills by
   * `energyRegen` per second.
   */
  stompBase: 0.2,
  stompPerCharge: 0.5,
  diveCost: 0.2,
  energyRegen: 0.2,
  /**
   * Energy spent per second while anchored. Anchoring shrugs off rams, so it
   * has to cost something, and what it costs is the energy for the next stomp.
   */
  anchorDrain: 0.3,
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
  /** Reserve that stomps and dives spend, 0 to 1. */
  energy = 1;
  /**
   * True on a step in which the ball has just made an attack: a stomp
   * released on the floor, or the landing from a dive. Only these can break
   * enemies. A plain jump and its landing still shake the floor, and a
   * Hopper will still jump at them, but they are not attacks.
   */
  madeWave = false;
  /** What it has done this step that is worth reporting. The simulation empties this. */
  readonly cues: PlayerCue[] = [];
  anchored = false;

  private jumpWasHeld = false;
  private stompWasHeld = false;
  private jumpBuffer = 0;
  private jumpCooldown = 0;
  private pushSteps = 0;
  private dived = false;
  private staggerSteps = 0;
  private shieldSteps = 0;
  private stepsInAir = 0;
  private fallSpeed = 0;
  private anchorSpent = false;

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

  /** True while a ram has knocked the ball loose and it cannot steer or brake. */
  get staggered(): boolean {
    return this.staggerSteps > 0;
  }

  /** True for a moment after being put back on the arena, while rams cannot stagger it. */
  get shielded(): boolean {
    return this.shieldSteps > 0;
  }

  /**
   * Called when an enemy's ram connects. The collision itself is the physics
   * engine's business; this takes away the ball's grip for a while so the
   * knock actually carries it somewhere. An anchored ball shrugs it off.
   */
  stagger(seconds: number): void {
    if (this.anchored || this.shielded) return;
    this.staggerSteps = Math.max(this.staggerSteps, Math.round(seconds * SIM_HZ));
    this.charge = 0;
    this.cues.push({ type: 'hit' });
  }

  /** Call once per step, before contacts are worked out. */
  update(input: PlayerInput, membrane: Membrane, dt: number): void {
    const ball = this.ball;
    // Just after leaving the surface still counts, so a press a moment late is not lost.
    const supported = ball.airSteps <= PLAYER.graceSteps;

    // Coming down after a proper flight. It only counts as an attack if it was a dive.
    const landed = ball.grounded && this.stepsInAir > PLAYER.flightSteps;
    this.madeWave = landed && this.dived;
    if (landed) {
      this.cues.push({ type: 'land', strength: Math.min(1, Math.abs(this.fallSpeed) / 11) });
    }
    this.stepsInAir = ball.airSteps;
    if (!ball.grounded) this.fallSpeed = ball.vy;

    // Weight only changes while the ball is on the floor. Getting heavier in
    // mid-air would hand it momentum it never earned.
    // Running dry drops the anchor, and it stays dropped until the key is let go.
    if (!input.anchor) this.anchorSpent = false;
    if (this.anchored) {
      this.energy = Math.max(0, this.energy - PLAYER.anchorDrain * dt);
      if (this.energy === 0) this.anchorSpent = true;
    }
    const wantAnchor = input.anchor && !this.anchorSpent;
    if (wantAnchor !== this.anchored && supported) {
      this.anchored = wantAnchor;
      this.cues.push({ type: 'anchor', on: wantAnchor });
      ball.setMass(this.anchored ? PLAYER.anchoredMass : PLAYER.mass);
    }

    if (this.shieldSteps > 0) this.shieldSteps--;
    if (this.staggerSteps > 0) {
      // Knocked loose: no steering, no braking, no moves until it wears off.
      this.staggerSteps--;
      this.jumpBuffer = 0;
      this.jumpWasHeld = input.jump;
      this.stompWasHeld = input.stomp;
      return;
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
      if (pressedInAir && !this.dived && this.energy >= PLAYER.diveCost) {
        this.dive();
      } else if (ball.airSteps <= PLAYER.graceSteps && this.energy >= PLAYER.stompBase) {
        // The charge can only grow as far as the reserve can pay for.
        const affordable = (this.energy - PLAYER.stompBase) / PLAYER.stompPerCharge;
        this.charge = Math.min(1, affordable, this.charge + dt / PLAYER.chargeTime);
      }
    } else {
      if (this.stompWasHeld && this.charge > 0 && ball.airSteps <= PLAYER.graceSteps) this.slam();
      this.charge = 0;
      if (!this.anchored) this.energy = Math.min(1, this.energy + PLAYER.energyRegen * dt);
    }

    this.jumpWasHeld = input.jump;
    this.stompWasHeld = input.stomp;
  }

  /** Forgets everything in progress. Used when the ball is put back on the arena. */
  clear(): void {
    this.staggerSteps = 0;
    this.anchorSpent = false;
    this.energy = 1;
    this.shieldSteps = Math.round(PLAYER.respawnShield * SIM_HZ);
    if (this.anchored) {
      this.anchored = false;
      this.ball.setMass(PLAYER.mass);
    }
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
    this.cues.push({ type: 'jump' });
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
    this.madeWave = true;
    this.cues.push({ type: 'slam', strength: this.charge });
    this.ball.kick(0, -(min + (max - min) * this.charge), 0);
    this.energy -= PLAYER.stompBase + PLAYER.stompPerCharge * this.charge;
  }

  /** A stomp begun in mid-air: stop rising and plunge. */
  private dive(): void {
    const ball = this.ball;
    const target = Math.min(ball.vy, 0) - PLAYER.diveSpeed;
    ball.kick(0, (target - ball.vy) * ball.mass, 0);
    this.dived = true;
    this.energy -= PLAYER.diveCost;
    this.cues.push({ type: 'dive' });
  }
}
