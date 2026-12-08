import { Ball } from './ball';
import { GRAVITY, SIM_HZ } from './constants';
import type { Membrane, SurfaceSample } from './membrane';
import type { RAPIER } from './physics';
import type { Player } from './player';

export type EnemyKind = 'roller' | 'hopper';

/** What an enemy is doing. Views use it to show a ram coming. */
export type EnemyState = 'chase' | 'windup' | 'dash' | 'recover';

export interface EnemyTuning {
  radius: number;
  mass: number;
  /** Bounciness against other balls, 0 to 1. */
  restitution: number;
  /** Speed it tries to hold while chasing, m/s. */
  speed: number;
  /**
   * Strongest push it can give itself, m/s^2. Kept weak: on a steep slope
   * gravity wins and the enemy slides downhill whatever it wants.
   */
  accel: number;
  /** Seconds to close most of the gap between current and wanted velocity. */
  response: number;
  /**
   * How hard the floor may hit it, in multiples of its own weight, before it
   * breaks. Resting is 1.
   */
  breakingLoad: number;
  /** Distance to the player at which it starts a ram, metres. */
  ramRange: number;
  /** Seconds it holds still before launching. This is the player's warning. */
  ramWindup: number;
  /** Speed of the ram, m/s. */
  ramSpeed: number;
  /** Seconds the ram lasts before the enemy gives up on it. */
  ramTime: number;
  /** Seconds it coasts afterwards, unable to steer. */
  ramRecover: number;
  /** Seconds the player loses grip for when a ram connects. */
  stagger: number;
}

/** What an enemy can see of the world when it decides what to do. */
export interface EnemyContext {
  player: Player;
  membrane: Membrane;
  /** Scratch space for reading the surface. */
  sample: SurfaceSample;
}

/**
 * Height above the floor enemies are dropped in from, metres. Kept low: a
 * heavy ball landing from high up makes a wave that breaks its neighbours.
 */
export const DROP_HEIGHT = 0.6;
/** Share of each new reading blended into the load, so one noisy step cannot break anything. */
const LOAD_SMOOTHING = 0.5;
/** Steps after dropping in during which an enemy cannot break or attack. Covers its landing. */
const ARMING_STEPS = Math.round(1.5 * SIM_HZ);
/** Extra reach, beyond touching, at which a ram counts as having hit. */
const HIT_MARGIN = 0.15;
/**
 * Steps after a ram ends during which the enemy is still braced. A ram means
 * tearing across the player's dent and bouncing off the player, both of which
 * load it far past its limit; without this every ram would be suicide.
 */
const BRACED_STEPS = Math.round(0.35 * SIM_HZ);

/**
 * Behaviour every enemy shares: chase the player, ram when close, and break
 * when the floor hits too hard.
 *
 * Enemies only steer while the surface is under them, so dents pull them in
 * and waves toss them about. A ram is a single kick; after it the enemy is a
 * loose ball until it recovers.
 */
export abstract class Enemy {
  abstract readonly kind: EnemyKind;
  readonly ball: Ball;
  /** How hard the floor is pushing on it, in multiples of its weight, smoothed over a few steps. */
  load = 1;
  /** Set once the floor has hit it too hard. The simulation removes it at the end of the step. */
  broken = false;
  state: EnemyState = 'chase';

  protected age = 0;
  private timer = 0;
  private braced = 0;
  private ramLanded = false;

  constructor(
    world: RAPIER.World,
    readonly tuning: EnemyTuning,
    x: number,
    y: number,
    z: number,
  ) {
    this.ball = new Ball(world, {
      radius: tuning.radius,
      mass: tuning.mass,
      x,
      y,
      z,
      restitution: tuning.restitution,
    });
  }

  /** True once it has landed and settled enough to fight and to break. */
  get armed(): boolean {
    return this.age > ARMING_STEPS;
  }

  /** Call once per step, before contacts are worked out. */
  update(context: EnemyContext): void {
    this.age++;
    if (this.braced > 0) this.braced--;
    const ball = this.ball;
    const target = context.player.ball;
    const dx = target.x - ball.x;
    const dz = target.z - ball.z;
    const distance = Math.hypot(dx, dz) || 1e-6;

    switch (this.state) {
      case 'chase':
        if (!ball.grounded) break;
        this.drive((dx / distance) * this.tuning.speed, (dz / distance) * this.tuning.speed);
        if (this.armed && distance < this.tuning.ramRange)
          this.enter('windup', this.tuning.ramWindup);
        break;

      case 'windup':
        if (ball.grounded) this.drive(0, 0);
        if (--this.timer <= 0 && ball.grounded) {
          // One kick straight at where the player is now. No homing after this.
          const speed = this.tuning.ramSpeed;
          ball.kick(
            ((dx / distance) * speed - ball.vx) * ball.mass,
            0,
            ((dz / distance) * speed - ball.vz) * ball.mass,
          );
          this.ramLanded = false;
          this.enter('dash', this.tuning.ramTime);
        }
        break;

      case 'dash':
        if (!this.ramLanded && distance < ball.radius + target.radius + HIT_MARGIN) {
          this.ramLanded = true;
          context.player.stagger(this.tuning.stagger);
        }
        if (--this.timer <= 0) {
          this.braced = BRACED_STEPS;
          this.enter('recover', this.tuning.ramRecover);
        }
        break;

      case 'recover':
        if (--this.timer <= 0) this.state = 'chase';
        break;
    }
  }

  /**
   * Reads the push of the floor and breaks if it is too much. The reading is
   * the real contact force, so anything that makes the surface hit harder
   * counts: a closer stomp, a bigger one, or two waves meeting underneath.
   * Call after contacts are worked out.
   */
  feel(): void {
    const weights = this.ball.support / (this.ball.mass * GRAVITY);
    this.load += (weights - this.load) * LOAD_SMOOTHING;
    if (this.canBreak() && this.load > this.tuning.breakingLoad) this.broken = true;
  }

  /**
   * Whether a hard enough hit from the floor would break it right now. Not
   * while it is ramming or has only just finished: then it is braced.
   */
  protected canBreak(): boolean {
    return this.armed && this.state !== 'dash' && this.braced === 0;
  }

  /** Pushes towards a wanted velocity, as hard as its grip allows. */
  protected drive(wantX: number, wantZ: number): void {
    const ball = this.ball;
    let ax = (wantX - ball.vx) / this.tuning.response;
    let az = (wantZ - ball.vz) / this.tuning.response;
    const wanted = Math.hypot(ax, az);
    if (wanted > this.tuning.accel) {
      ax *= this.tuning.accel / wanted;
      az *= this.tuning.accel / wanted;
    }
    ball.fx += ax * ball.mass;
    ball.fz += az * ball.mass;
  }

  private enter(state: EnemyState, seconds: number): void {
    this.state = state;
    this.timer = Math.round(seconds * SIM_HZ);
  }
}
