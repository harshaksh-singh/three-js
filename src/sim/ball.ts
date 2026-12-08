import { RAPIER } from './physics';

export interface BallOptions {
  radius: number;
  mass: number;
  x: number;
  y: number;
  z: number;
  restitution?: number;
}

/**
 * A rigid sphere. The engine owns its motion and collisions with other balls; this adds
 * what the engine does not know: whether the membrane is holding it up.
 */
export class Ball {
  readonly radius: number;
  readonly rigid: RAPIER.RigidBody;
  private readonly collider: RAPIER.Collider;
  private currentMass: number;

  // Position and velocity, copied from the engine after every step.
  x = 0;
  y = 0;
  z = 0;
  // One step earlier, for blending when drawing.
  previousX = 0;
  previousY = 0;
  previousZ = 0;
  vx = 0;
  vy = 0;
  vz = 0;

  // Newtons, collected during the current step.
  fx = 0;
  fy = 0;
  fz = 0;

  grounded = false;
  /** Steps since the membrane last pushed on it. */
  airSteps = 0;
  /** Newtons. */
  support = 0;
  /** Metres sunk into the surface. */
  depth = 0;

  constructor(world: RAPIER.World, options: BallOptions) {
    this.radius = options.radius;
    this.currentMass = options.mass;

    // Spin is not simulated; views roll the ball for show. Sleeping is off
    // because the floor can start moving under a ball that looks at rest.
    const body = RAPIER.RigidBodyDesc.dynamic()
      .setTranslation(options.x, options.y, options.z)
      .lockRotations()
      .setCanSleep(false);
    this.rigid = world.createRigidBody(body);

    const shape = RAPIER.ColliderDesc.ball(options.radius)
      .setMass(options.mass)
      .setFriction(0)
      .setRestitution(options.restitution ?? 0.5);
    this.collider = world.createCollider(shape, this.rigid);

    this.pull();
    this.previousX = this.x;
    this.previousY = this.y;
    this.previousZ = this.z;
  }

  get mass(): number {
    return this.currentMass;
  }

  setMass(mass: number): void {
    if (mass === this.currentMass) return;
    this.currentMass = mass;
    this.collider.setMass(mass);
    this.rigid.recomputeMassPropertiesFromColliders();
  }

  get speed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  /** Impulses in N*s. */
  kick(ix: number, iy: number, iz: number): void {
    this.rigid.applyImpulse({ x: ix, y: iy, z: iz }, true);
    this.vx += ix / this.currentMass;
    this.vy += iy / this.currentMass;
    this.vz += iz / this.currentMass;
  }

  place(x: number, y: number, z: number): void {
    this.rigid.setTranslation({ x, y, z }, true);
    this.rigid.setLinvel({ x: 0, y: 0, z: 0 }, true);
    this.fx = this.fy = this.fz = 0;
    this.grounded = false;
    this.airSteps = 0;
    this.support = 0;
    this.depth = 0;
    this.pull();
    // It was moved, not rolled: there is nothing to blend from.
    this.previousX = this.x;
    this.previousY = this.y;
    this.previousZ = this.z;
  }

  pushForces(dt: number): void {
    if (this.fx !== 0 || this.fy !== 0 || this.fz !== 0) {
      this.rigid.applyImpulse({ x: this.fx * dt, y: this.fy * dt, z: this.fz * dt }, true);
    }
    this.fx = this.fy = this.fz = 0;
  }

  pull(): void {
    this.previousX = this.x;
    this.previousY = this.y;
    this.previousZ = this.z;
    const p = this.rigid.translation();
    const v = this.rigid.linvel();
    this.x = p.x;
    this.y = p.y;
    this.z = p.z;
    this.vx = v.x;
    this.vy = v.y;
    this.vz = v.z;
  }
}
