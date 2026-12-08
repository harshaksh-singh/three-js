import { SIM_DT, SIM_HZ } from './constants';
import { Enemy, type EnemyContext } from './enemy';

export interface HopTuning {
  /** Upward speed of a hop, m/s. Enough air time for one wave to pass underneath. */
  speed: number;
  /** How far out it feels the floor for an approaching wave, metres. */
  senseRadius: number;
  /** Points around itself at which it feels the floor. */
  sensePoints: number;
  /** Surface speed that sets off a hop, m/s. */
  trigger: number;
  /** Radius of the patch of floor it pushes off from, metres. */
  footprint: number;
  /**
   * Steps over which it pushes off. A light Hopper can kick off in one; a
   * heavy one has to spread the push out or it would punch through the floor.
   */
  pushSteps: number;
  /**
   * Seconds after coming down from a hop during which the landing does not
   * count against it. Its legs take the shock; without this its own hop
   * would break it.
   */
  settle: number;
  /**
   * Seconds after a landing before it can hop again. This is its weakness:
   * a second wave arriving inside this window finds it on the floor.
   */
  cooldown: number;
}

/** Steps after a hop's first touchdown in which further bounces still belong to that landing. */
const BOUNCE_STEPS = Math.round(0.6 * SIM_HZ);

export const HOP: HopTuning = {
  speed: 4.6,
  senseRadius: 2,
  sensePoints: 6,
  trigger: 1,
  footprint: 0.9,
  pushSteps: 1,
  settle: 0.25,
  cooldown: 1.2,
};

/**
 * An enemy that reads the floor. It feels the surface around itself and hops
 * the moment something fast is coming, so a single wave passes underneath it.
 * It cannot hop again straight away, which is when a second wave gets it.
 */
export class Hopper extends Enemy {
  /** How it hops. Set straight after construction for anything but an ordinary Hopper. */
  hop: HopTuning = HOP;
  /** True from take-off until it touches down again. */
  airborne = false;

  private cooldown = 0;
  private pushLeft = 0;
  private bouncing = 0;

  override update(context: EnemyContext): void {
    if (this.bouncing > 0) this.bouncing--;
    if (this.pushLeft > 0) {
      this.pushOff(context);
    } else if (!this.airborne) {
      if (this.cooldown > 0) this.cooldown--;
      if (this.armed && this.cooldown === 0 && this.ball.grounded && this.waveComing(context)) {
        this.airborne = true;
        this.cues.push('hop');
        this.pushLeft = this.hop.pushSteps;
        this.pushOff(context);
      }
    }
    super.update(context);
  }

  /** How ready it is to hop again: 0 just after landing, 1 when it can. */
  get readiness(): number {
    return 1 - this.cooldown / Math.round(this.hop.cooldown * SIM_HZ);
  }

  protected override landed(): void {
    if (this.airborne && this.pushLeft === 0) {
      this.airborne = false;
      this.cooldown = Math.round(this.hop.cooldown * SIM_HZ);
      this.bouncing = BOUNCE_STEPS;
      this.cushionFor(this.hop.settle);
    } else if (this.bouncing > 0) {
      // Still skipping across the floor from the same hop.
      this.cushionFor(this.hop.settle);
    }
  }

  /** Feels the floor on a ring around itself for anything moving fast. */
  private waveComing({ membrane, sample }: EnemyContext): boolean {
    const { x, z } = this.ball;
    const { sensePoints, senseRadius, trigger } = this.hop;
    for (let n = 0; n < sensePoints; n++) {
      const angle = (n / sensePoints) * Math.PI * 2;
      membrane.sample(x + Math.cos(angle) * senseRadius, z + Math.sin(angle) * senseRadius, sample);
      if (Math.abs(sample.velocity) > trigger) return true;
    }
    return false;
  }

  /** One step of pushing off: up for the Hopper, down just as hard for the floor. */
  private pushOff({ membrane }: EnemyContext): void {
    const ball = this.ball;
    const force = (ball.mass * this.hop.speed) / (this.hop.pushSteps * SIM_DT);
    ball.fy += force;
    membrane.applyForce(ball.x, ball.z, -force, this.hop.footprint);
    this.pushLeft--;
  }
}
