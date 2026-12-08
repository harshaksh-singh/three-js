import { SIM_HZ } from './constants';
import { Enemy, type EnemyContext, type EnemyTuning } from './enemy';

export const HOPPER: EnemyTuning = {
  radius: 0.4,
  mass: 15,
  restitution: 0.6,
  speed: 2.8,
  accel: 5,
  response: 0.25,
  breakingLoad: 2.6,
  ramRange: 4.8,
  ramWindup: 0.7,
  ramSpeed: 11,
  ramTime: 0.6,
  ramRecover: 1.3,
  stagger: 0.7,
};

export const HOP = {
  /** Upward speed of a hop, m/s. Enough air time for one wave to pass underneath. */
  speed: 4.6,
  /** How far out it feels the floor for an approaching wave, metres. */
  senseRadius: 2,
  /** Points around itself at which it feels the floor. */
  sensePoints: 6,
  /** Surface speed that sets off a hop, m/s. */
  trigger: 1,
  /** Radius of the patch of floor it pushes off from, metres. */
  footprint: 0.9,
  /**
   * Steps after coming down from a hop during which the landing cannot break
   * it. Its legs take the shock; without this its own hop would be fatal.
   */
  landingGrace: Math.round(0.25 * SIM_HZ),
  /** Steps after a hop's first touchdown in which further bounces are still part of that landing. */
  bounceWindow: Math.round(0.6 * SIM_HZ),
  /** Steps off the floor that count as having been in the air, for spotting a touchdown. */
  airborneSteps: 4,
  /**
   * Seconds after a landing before it can hop again. This is its weakness:
   * a second wave arriving inside this window finds it on the floor.
   */
  cooldown: 1.4,
};

/**
 * An enemy that reads the floor. It feels the surface around itself and hops
 * the moment something fast is coming, so a single wave passes underneath it.
 * It cannot hop again straight away, which is when a second wave gets it.
 */
export class Hopper extends Enemy {
  readonly kind = 'hopper';
  /** True from take-off until it touches down again. */
  airborne = false;

  private cooldown = 0;
  private grace = 0;
  private bounces = 0;
  private stepsOffFloor = 0;

  override update(context: EnemyContext): void {
    if (!this.airborne) {
      if (this.cooldown > 0) this.cooldown--;
      if (this.armed && this.cooldown === 0 && this.ball.grounded && this.waveComing(context)) {
        this.hop(context);
      }
    }
    super.update(context);
  }

  override feel(): void {
    const ball = this.ball;

    // A touchdown has to be caught here, on the very step contact resumes,
    // or the landing shock would register before the legs had absorbed it.
    // Only its own hops are cushioned. Being thrown by a wave and coming
    // down hard hurts it like anything else.
    const touchedDown = ball.grounded && this.stepsOffFloor > HOP.airborneSteps;
    this.stepsOffFloor = ball.airSteps;
    if (this.bounces > 0) this.bounces--;
    if (touchedDown && (this.airborne || this.bounces > 0)) {
      this.grace = HOP.landingGrace;
      if (this.airborne) {
        this.airborne = false;
        this.cooldown = Math.round(HOP.cooldown * SIM_HZ);
        this.bounces = HOP.bounceWindow;
      }
    }

    if (this.grace > 0) {
      this.grace--;
      this.load = 1;
      return;
    }
    super.feel();
  }

  /** How ready it is to hop again: 0 just after landing, 1 when it can. */
  get readiness(): number {
    return 1 - this.cooldown / Math.round(HOP.cooldown * SIM_HZ);
  }

  /** Feels the floor on a ring around itself for anything moving fast. */
  private waveComing({ membrane, sample }: EnemyContext): boolean {
    const { x, z } = this.ball;
    for (let n = 0; n < HOP.sensePoints; n++) {
      const angle = (n / HOP.sensePoints) * Math.PI * 2;
      membrane.sample(
        x + Math.cos(angle) * HOP.senseRadius,
        z + Math.sin(angle) * HOP.senseRadius,
        sample,
      );
      if (Math.abs(sample.velocity) > HOP.trigger) return true;
    }
    return false;
  }

  /** Pushes off: up for the Hopper, down by the same amount for the floor. */
  private hop({ membrane }: EnemyContext): void {
    const ball = this.ball;
    const impulse = ball.mass * HOP.speed;
    ball.kick(0, impulse, 0);
    membrane.applyImpulse(ball.x, ball.z, -impulse, HOP.footprint);
    this.airborne = true;
  }
}
