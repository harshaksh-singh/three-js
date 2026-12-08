import { Ball } from './ball';
import { GRAVITY, SIM_HZ } from './constants';
import type { Membrane, SurfaceSample } from './membrane';
import type { RAPIER } from './physics';
import type { Player } from './player';

export type EnemyKind = 'roller' | 'hopper' | 'brute' | 'warden' | 'tyrant';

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
   * How hard the floor may hit it, in multiples of its own weight, before a
   * plate breaks. Resting is 1.
   */
  breakingLoad: number;
  /** How many hard hits it takes. Ordinary enemies have one; bosses have many. */
  plates: number;
  /** Seconds after losing a plate during which it cannot lose another. */
  guard: number;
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

/** A moment in an enemy's behaviour worth reporting. The simulation turns these into events. */
export type EnemyCue = 'windup' | 'dash' | 'hop' | 'crack';

/** What an enemy can see of the world when it decides what to do. */
export interface EnemyContext {
  player: Player;
  membrane: Membrane;
  /** Scratch space for reading the surface. */
  sample: SurfaceSample;
  /**
   * True while a shockwave the player made is still crossing the arena.
   * Enemies can only be broken while this is set.
   */
  waveLive: boolean;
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
 * How far an enemy must rise after leaving the floor for it to count as a
 * flight, in metres. Leaving the floor is not enough: the trough of a wave
 * drops the floor from under an enemy, which then only falls until the floor
 * comes back up into it.
 */
const FLIGHT_RISE = 0.12;
/**
 * Returns a tougher version of an enemy for later rounds: quicker to close
 * in, quicker to ram, and a little harder to break.
 *
 * @param threat 0 leaves the tuning untouched; 1 is the hardest the campaign gets
 */
export function hardened(tuning: EnemyTuning, threat: number): EnemyTuning {
  if (threat <= 0) return tuning;
  return {
    ...tuning,
    speed: tuning.speed * (1 + 0.4 * threat),
    accel: tuning.accel * (1 + 0.6 * threat),
    ramSpeed: tuning.ramSpeed * (1 + 0.2 * threat),
    ramWindup: tuning.ramWindup * (1 - 0.4 * threat),
    ramRecover: tuning.ramRecover * (1 - 0.4 * threat),
    breakingLoad: tuning.breakingLoad + 0.25 * threat,
  };
}

/**
 * Behaviour every enemy shares: chase the player, ram when close, and break
 * when the floor hits too hard.
 *
 * Enemies only steer while the surface is under them, so dents pull them in
 * and waves toss them about. A ram is a single kick; after it the enemy is a
 * loose ball until it recovers.
 */
export class Enemy {
  readonly ball: Ball;
  /** How hard the floor is pushing on it, in multiples of its weight, smoothed over a few steps. */
  load = 1;
  /** Hard hits it can still take. */
  plates: number;
  /** Set once its last plate has gone. The simulation removes it at the end of the step. */
  broken = false;
  state: EnemyState = 'chase';
  /** What it has done this step that is worth reporting. The simulation empties this. */
  readonly cues: EnemyCue[] = [];

  protected age = 0;
  private timer = 0;
  private braced = 0;
  private guard = 0;
  private cushion = 0;
  private waveLive = false;
  private wasOffFloor = false;
  private liftOffHeight = 0;
  private flightPeak = 0;
  private ramLanded = false;

  constructor(
    readonly kind: EnemyKind,
    world: RAPIER.World,
    readonly tuning: EnemyTuning,
    x: number,
    y: number,
    z: number,
  ) {
    this.plates = tuning.plates;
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

  /** True for a moment after it has lost a plate, while it cannot lose another. */
  get guarded(): boolean {
    return this.guard > 0;
  }

  /** Call once per step, before contacts are worked out. */
  update(context: EnemyContext): void {
    this.age++;
    this.waveLive = context.waveLive;
    if (this.braced > 0) this.braced--;
    if (this.guard > 0) this.guard--;
    const ball = this.ball;
    const target = context.player.ball;
    const dx = target.x - ball.x;
    const dz = target.z - ball.z;
    const distance = Math.hypot(dx, dz) || 1e-6;

    switch (this.state) {
      case 'chase':
        if (!ball.grounded) break;
        this.drive((dx / distance) * this.tuning.speed, (dz / distance) * this.tuning.speed);
        if (this.armed && distance < this.tuning.ramRange) {
          this.enter('windup', this.tuning.ramWindup);
          this.cues.push('windup');
        }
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
          this.cues.push('dash');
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
   * Reads the push of the floor and loses a plate if it is too much. The
   * reading is the real contact force, so anything that makes the surface hit
   * harder counts: a closer stomp, a bigger one, or two waves meeting
   * underneath. Call after contacts are worked out.
   */
  feel(): void {
    const ball = this.ball;

    // Follow it while it is off the floor, to tell a flight from a drop.
    if (!ball.grounded) {
      if (!this.wasOffFloor) {
        this.liftOffHeight = ball.y;
        this.flightPeak = ball.y;
      }
      this.flightPeak = Math.max(this.flightPeak, ball.y);
    }
    // A touchdown has to be caught here, on the very step contact resumes,
    // so that a kind which absorbs its own landings can do so in time.
    const flew = this.flightPeak - this.liftOffHeight > FLIGHT_RISE;
    if (ball.grounded && this.wasOffFloor && flew) this.landed();
    this.wasOffFloor = !ball.grounded;

    if (this.cushion > 0) {
      this.cushion--;
      this.load = 1;
      return;
    }

    const weights = ball.support / (ball.mass * GRAVITY);
    this.load += (weights - this.load) * LOAD_SMOOTHING;
    if (this.canBreak() && this.load > this.tuning.breakingLoad) {
      this.plates--;
      this.guard = Math.round(this.tuning.guard * SIM_HZ);
      if (this.plates <= 0) this.broken = true;
      else this.cues.push('crack');
    }
  }

  /** Called on the step it comes back down onto the floor after a flight. */
  protected landed(): void {}

  /** Makes the floor's push not count for this long. For kinds that absorb their own landings. */
  protected cushionFor(seconds: number): void {
    this.cushion = Math.max(this.cushion, Math.round(seconds * SIM_HZ));
  }

  /**
   * Whether a hard enough hit from the floor would cost it a plate right now.
   *
   * Only while one of the player's shockwaves is crossing the arena. The
   * floor jolts enemies for plenty of other reasons (their own rams, the rim,
   * each other, the player's dent rolling past) and if those counted, things
   * would break for no reason anyone could see. Also not while it is ramming
   * or has only just finished, and not straight after losing a plate.
   */
  protected canBreak(): boolean {
    return (
      this.waveLive && this.armed && this.state !== 'dash' && this.braced === 0 && this.guard === 0
    );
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
