import { SIM_DT, SIM_HZ } from './constants';
import { Enemy, type EnemyContext } from './enemy';

export interface HopTuning {
  /** m/s. Enough air time for one wave to pass underneath. */
  speed: number;
  /** Metres. */
  senseRadius: number;
  sensePoints: number;
  /** Surface speed that sets off a hop, m/s. */
  trigger: number;
  /** Metres. */
  footprint: number;
  /** A heavy one has to spread the push out or it would punch through the floor. */
  pushSteps: number;
  /** Seconds its own landing does not count. Without this its hop would break it. */
  settle: number;
  /** Seconds before it can hop again. A second wave inside this window gets it. */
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

/** Hops over a wave it feels coming, then cannot hop again for a moment. */
export class Hopper extends Enemy {
  /** How it hops. Set straight after construction for anything but an ordinary Hopper. */
  hop: HopTuning = HOP;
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

  /** 0 just after landing, 1 when it can hop again. */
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

  private pushOff({ membrane }: EnemyContext): void {
    const ball = this.ball;
    const force = (ball.mass * this.hop.speed) / (this.hop.pushSteps * SIM_DT);
    ball.fy += force;
    membrane.applyForce(ball.x, ball.z, -force, this.hop.footprint);
    this.pushLeft--;
  }
}
