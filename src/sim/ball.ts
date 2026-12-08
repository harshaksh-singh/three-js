import { RAPIER } from './physics';

export interface BallOptions {
  radius: number;
  mass: number;
  x: number;
  y: number;
  z: number;
  /** Bounciness against other balls, 0 to 1. */
  restitution?: number;
}

/**
 * A rigid sphere. The physics engine owns its motion and its collisions with
 * other balls; this class adds what the engine does not know about: whether
 * the membrane is holding the ball up, and the forces the game wants to apply.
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
  // Where it was one step earlier. Views blend between the two for smooth motion.
  previousX = 0;
  previousY = 0;
  previousZ = 0;
  vx = 0;
  vy = 0;
  vz = 0;

  // Force collected during the current step, in newtons.
  fx = 0;
  fy = 0;
  fz = 0;

  /** True while the membrane is pushing on the ball. */
  grounded = false;
  /** Steps since the membrane last pushed on it. */
  airSteps = 0;
  /** How hard the membrane pushes, in newtons. */
  support = 0;
  /** How far the ball has sunk into the surface, in metres. */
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

  /** Horizontal speed in m/s. */
  get speed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  /** Changes the ball's velocity at once. Values are impulses in N*s. */
  kick(ix: number, iy: number, iz: number): void {
    this.rigid.applyImpulse({ x: ix, y: iy, z: iz }, true);
    this.vx += ix / this.currentMass;
    this.vy += iy / this.currentMass;
    this.vz += iz / this.currentMass;
  }

  /** Puts the ball somewhere, at rest. */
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

  /** Hands the force collected this step to the engine. */
  pushForces(dt: number): void {
    if (this.fx !== 0 || this.fy !== 0 || this.fz !== 0) {
      this.rigid.applyImpulse({ x: this.fx * dt, y: this.fy * dt, z: this.fz * dt }, true);
    }
    this.fx = this.fy = this.fz = 0;
  }

  /** Copies position and velocity back from the engine. */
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
