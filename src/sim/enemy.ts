import { Ball } from './ball';
import { GRAVITY, SIM_HZ } from './constants';
import type { Membrane, SurfaceSample } from './membrane';
import type { RAPIER } from './physics';
import type { Player } from './player';

export type EnemyKind = 'roller' | 'hopper' | 'brute' | 'splitter' | 'mite' | 'warden' | 'tyrant';

export type EnemyState = 'chase' | 'windup' | 'dash' | 'recover';

export interface EnemyTuning {
  radius: number;
  mass: number;
  restitution: number;
  /** m/s */
  speed: number;
  /** m/s^2. Weak on purpose, so a steep slope overpowers it. */
  accel: number;
  response: number;
  /** Multiples of its own weight. Resting is 1. */
  breakingLoad: number;
  plates: number;
  /** Seconds of immunity after losing a plate. */
  guard: number;
  /** Metres from the player. */
  ramRange: number;
  /** Seconds. This is the player's warning. */
  ramWindup: number;
  /** m/s */
  ramSpeed: number;
  /** Seconds. */
  ramTime: number;
  /** Seconds it cannot steer afterwards. */
  ramRecover: number;
  /** Seconds the player loses grip on a hit. */
  stagger: number;
}

export type EnemyCue = 'windup' | 'dash' | 'hop' | 'crack' | 'parry';

export interface EnemyContext {
  player: Player;
  membrane: Membrane;
  sample: SurfaceSample;
  /** A shockwave from the player is still live. Enemies only break while it is. */
  waveLive: boolean;
}

// Metres. Kept low: a heavy ball landing from high up makes a wave that breaks its neighbours.
export const DROP_HEIGHT = 0.6;
// Smooths the load so one noisy step cannot break anything.
const LOAD_SMOOTHING = 0.5;
// Covers an enemy's own landing.
const ARMING_STEPS = Math.round(1.5 * SIM_HZ);
const HIT_MARGIN = 0.15;
// A ram loads the enemy far past its own limit. Without this every ram would be suicide.
const BRACED_STEPS = Math.round(0.35 * SIM_HZ);
// Metres. A wave's trough also drops the floor from under an enemy, so only a real rise
// counts as a flight.
const FLIGHT_RISE = 0.12;
// A parried enemy leaves at this share of its ram speed, and is dazed for this many times
// its usual recovery.
const PARRY_BOUNCE = 0.5;
const PARRY_DAZE = 2;

/** Tougher tuning for later rounds. A threat of 0 returns the tuning untouched. */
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

/** Chases the player, rams when close, and loses a plate when the floor hits too hard. */
export class Enemy {
  readonly ball: Ball;
  /** Push from the floor in multiples of its weight, smoothed. */
  load = 1;
  plates: number;
  broken = false;
  state: EnemyState = 'chase';
  readonly cues: EnemyCue[] = [];
  /** What it was hardened by when it dropped in. Anything it splits into gets the same. */
  threat = 0;
  /** Holes it has knocked in the rim so far. Only bosses do. */
  breaches = 0;
  /** Thrown back by a parry and not yet steering again. */
  dazed = false;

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

  get armed(): boolean {
    return this.age > ARMING_STEPS;
  }

  get guarded(): boolean {
    return this.guard > 0;
  }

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
          if (context.player.parry()) {
            this.throwBack(dx / distance, dz / distance);
            break;
          }
          context.player.stagger(this.tuning.stagger);
        }
        if (--this.timer <= 0) {
          this.braced = BRACED_STEPS;
          this.enter('recover', this.tuning.ramRecover);
        }
        break;

      case 'recover':
        if (--this.timer <= 0) {
          this.state = 'chase';
          this.dazed = false;
        }
        break;
    }
  }

  /** Reads the contact force and loses a plate if it is over the limit. */
  feel(): void {
    const ball = this.ball;

    if (!ball.grounded) {
      if (!this.wasOffFloor) {
        this.liftOffHeight = ball.y;
        this.flightPeak = ball.y;
      }
      this.flightPeak = Math.max(this.flightPeak, ball.y);
    }
    // Caught on the step contact resumes, so a Hopper can absorb its own landing in time.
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

  protected landed(): void {}

  protected cushionFor(seconds: number): void {
    this.cushion = Math.max(this.cushion, Math.round(seconds * SIM_HZ));
  }

  /**
   * Only the player's shockwaves count. The floor jolts enemies for other reasons too
   * (their own rams, the rim, each other) and when those counted, things broke for no
   * visible cause.
   */
  protected canBreak(): boolean {
    return (
      this.waveLive && this.armed && this.state !== 'dash' && this.braced === 0 && this.guard === 0
    );
  }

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

  /**
   * Sent back the way it came before the two ever touch. It is not braced the way it is
   * after a ram that lands, so a stomp can catch it while it is dazed.
   */
  private throwBack(towardX: number, towardZ: number): void {
    const ball = this.ball;
    const speed = this.tuning.ramSpeed * PARRY_BOUNCE;
    ball.kick(
      (-towardX * speed - ball.vx) * ball.mass,
      0,
      (-towardZ * speed - ball.vz) * ball.mass,
    );
    this.dazed = true;
    this.enter('recover', this.tuning.ramRecover * PARRY_DAZE);
    this.cues.push('parry');
  }

  private enter(state: EnemyState, seconds: number): void {
    this.state = state;
    this.timer = Math.round(seconds * SIM_HZ);
  }
}
