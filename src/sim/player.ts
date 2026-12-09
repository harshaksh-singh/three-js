import { Ball } from './ball';
import { SIM_HZ } from './constants';
import type { Membrane } from './membrane';
import type { RAPIER } from './physics';
import { ECHO_DELAY, ECHO_FALLOFF, boostsFor, noLevels, type Boosts } from './upgrades';

export interface PlayerInput {
  /** World space. Length above 1 is clamped. */
  moveX: number;
  moveZ: number;
  jump: boolean;
  stomp: boolean;
  anchor: boolean;
}

export function noInput(): PlayerInput {
  return { moveX: 0, moveZ: 0, jump: false, stomp: false, anchor: false };
}

export type PlayerCue =
  | { type: 'slam'; strength: number }
  | { type: 'jump' }
  | { type: 'dive' }
  | { type: 'land'; strength: number }
  | { type: 'anchor'; on: boolean }
  | { type: 'hit' }
  | { type: 'block' };

export const PLAYER = {
  radius: 0.6,
  mass: 60,
  anchoredMass: 120,
  /** m/s. Below the 9 m/s wave speed of rubber. */
  speed: 6,
  anchoredSpeed: 2.2,
  chargingSlowdown: 0.45,
  /** Seconds to close most of the gap between current and wanted velocity. */
  response: 0.1,
  /** m/s^2 */
  accel: 26,
  airAccel: 6,
  /** m/s^2. Weak on purpose: it holds on a gentle slope, but a steep wave face carries it off. */
  idleBrake: 9,
  /** m/s */
  jumpSpeed: 5.6,
  /**
   * Spread over several steps. A single-step kick would pour it all into the few
   * kilograms of membrane under the ball.
   */
  jumpPushSteps: 12,
  /** Metres. */
  jumpFootprint: 1.1,
  /** Seconds. */
  chargeTime: 1,
  /** N*s, from a tap to a full charge. A fixed impulse, so an anchored ball stomps no harder. */
  slamImpulse: { min: 150, max: 620 },
  /** m/s */
  diveSpeed: 9,
  /** A jump or stomp still counts this many steps after leaving the surface. */
  graceSteps: 8,
  /** A jump pressed this many steps before landing still fires on landing. */
  bufferSteps: 10,
  jumpCooldown: 30,
  /** Steps in the air before coming down counts as a landing. */
  flightSteps: 20,
  /** Seconds of immunity to staggering after a respawn. */
  respawnShield: 2,
  /** Energy runs from 0 to 1. A tap costs stompBase; a full charge adds stompPerCharge. */
  stompBase: 0.2,
  stompPerCharge: 0.5,
  diveCost: 0.2,
  energyRegen: 0.2,
  /** Per second. Anchoring spends the energy the next stomp needs. */
  anchorDrain: 0.3,
  /** Seconds after the anchor drops in which a ram is turned back. */
  parryWindow: 0.22,
  /** Seconds the anchor must have been up first. Without this, mashing the key parries everything. */
  parryRest: 0.5,
  /** Energy handed back for each ram turned. */
  parryRefund: 0.25,
};

const PARRY_STEPS = Math.round(PLAYER.parryWindow * SIM_HZ);
const PARRY_REST = Math.round(PLAYER.parryRest * SIM_HZ);

/** The ball the player steers. Every move goes through the same physics as everything else. */
export class Player {
  readonly ball: Ball;
  /** 0 to 1. */
  charge = 0;
  /** 0 to 1. */
  energy = 1;
  /** Set on the step an attack lands: a released stomp, or a dive landing. A jump is not one. */
  madeWave = false;
  readonly cues: PlayerCue[] = [];
  anchored = false;
  /** What upgrades have changed. Set by whoever runs the game's rules. */
  boosts: Boosts = boostsFor(noLevels());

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
  private parrySteps = 0;
  private restSteps = PARRY_REST;
  private echoes: { steps: number; impulse: number; strength: number }[] = [];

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

  get staggered(): boolean {
    return this.staggerSteps > 0;
  }

  get shielded(): boolean {
    return this.shieldSteps > 0;
  }

  get parrying(): boolean {
    return this.anchored && this.parrySteps > 0;
  }

  /**
   * A ram is about to land. Returns true if the anchor went down just in time, in which
   * case the enemy is the one sent flying.
   */
  parry(): boolean {
    if (!this.parrying) return false;
    // An enemy that was already touching has pushed before its ram counts as landed.
    // Digging in cancels that.
    const ball = this.ball;
    ball.kick(-ball.vx * ball.mass, 0, -ball.vz * ball.mass);
    this.energy = Math.min(1, this.energy + PLAYER.parryRefund);
    return true;
  }

  /** A ram connected. The collision is the engine's; this removes grip so the knock carries. */
  stagger(seconds: number): void {
    if (this.shielded) return;
    if (this.anchored) {
      this.cues.push({ type: 'block' });
      return;
    }
    const steps = Math.round(seconds * this.boosts.stagger * SIM_HZ);
    this.staggerSteps = Math.max(this.staggerSteps, steps);
    this.charge = 0;
    this.cues.push({ type: 'hit' });
  }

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
      this.energy = Math.max(0, this.energy - PLAYER.anchorDrain * this.boosts.anchorDrain * dt);
      if (this.energy === 0) this.anchorSpent = true;
    }
    const wantAnchor = input.anchor && !this.anchorSpent;
    if (wantAnchor !== this.anchored && supported) {
      this.anchored = wantAnchor;
      this.parrySteps = wantAnchor && this.restSteps >= PARRY_REST ? PARRY_STEPS : 0;
      this.cues.push({ type: 'anchor', on: wantAnchor });
      ball.setMass(this.anchored ? PLAYER.anchoredMass : PLAYER.mass);
    }

    if (this.parrySteps > 0) this.parrySteps--;
    this.restSteps = this.anchored ? 0 : this.restSteps + 1;

    if (this.shieldSteps > 0) this.shieldSteps--;
    if (this.staggerSteps > 0) {
      this.staggerSteps--;
      this.echoes.length = 0;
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
    this.playEchoes(supported);

    const diveCost = PLAYER.diveCost * this.boosts.diveCost;
    if (input.stomp) {
      const pressedInAir = !this.stompWasHeld && ball.airSteps > PLAYER.graceSteps;
      if (pressedInAir && !this.dived && this.energy >= diveCost) {
        this.dive(diveCost);
      } else if (ball.airSteps <= PLAYER.graceSteps && this.energy >= PLAYER.stompBase) {
        // The charge can only grow as far as the reserve can pay for.
        const affordable = (this.energy - PLAYER.stompBase) / PLAYER.stompPerCharge;
        const gain = dt / (PLAYER.chargeTime * this.boosts.chargeTime);
        this.charge = Math.min(1, affordable, this.charge + gain);
      }
    } else {
      if (this.stompWasHeld && this.charge > 0 && ball.airSteps <= PLAYER.graceSteps) this.slam();
      this.charge = 0;
      if (!this.anchored) {
        this.energy = Math.min(1, this.energy + PLAYER.energyRegen * this.boosts.regen * dt);
      }
    }

    this.jumpWasHeld = input.jump;
    this.stompWasHeld = input.stomp;
  }

  clear(): void {
    this.staggerSteps = 0;
    this.anchorSpent = false;
    this.parrySteps = 0;
    this.restSteps = PARRY_REST;
    this.energy = 1;
    this.shieldSteps = Math.round(PLAYER.respawnShield * SIM_HZ);
    if (this.anchored) {
      this.anchored = false;
      this.ball.setMass(PLAYER.mass);
    }
    this.charge = 0;
    this.echoes.length = 0;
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

  private pushOff(membrane: Membrane, dt: number): void {
    const ball = this.ball;
    const speed = PLAYER.jumpSpeed * this.boosts.jump;
    const force = (PLAYER.mass * speed) / (PLAYER.jumpPushSteps * dt);
    ball.fy += force;
    membrane.applyForce(ball.x, ball.z, -force, PLAYER.jumpFootprint);
    this.pushSteps--;
  }

  /** Kicks the ball only. The membrane feels it through contact. */
  private slam(): void {
    const { min, max } = PLAYER.slamImpulse;
    const impulse = (min + (max - min) * this.charge) * this.boosts.slam;
    this.madeWave = true;
    this.cues.push({ type: 'slam', strength: this.charge });
    this.ball.kick(0, -impulse, 0);
    this.energy -= PLAYER.stompBase + PLAYER.stompPerCharge * this.charge;

    for (let n = 1; n <= this.boosts.echoes; n++) {
      const share = Math.pow(ECHO_FALLOFF, n);
      this.echoes.push({
        steps: Math.round(n * ECHO_DELAY * SIM_HZ),
        impulse: impulse * share,
        strength: this.charge * share,
      });
    }
  }

  /** Fires any echo whose time has come. One that comes due in mid-air is lost. */
  private playEchoes(supported: boolean): void {
    for (let i = this.echoes.length - 1; i >= 0; i--) {
      const echo = this.echoes[i];
      if (--echo.steps > 0) continue;
      this.echoes.splice(i, 1);
      if (!supported) continue;
      this.madeWave = true;
      this.cues.push({ type: 'slam', strength: echo.strength });
      this.ball.kick(0, -echo.impulse, 0);
    }
  }

  private dive(cost: number): void {
    const ball = this.ball;
    const target = Math.min(ball.vy, 0) - PLAYER.diveSpeed;
    ball.kick(0, (target - ball.vy) * ball.mass, 0);
    this.dived = true;
    this.energy -= cost;
    this.cues.push({ type: 'dive' });
  }
}
