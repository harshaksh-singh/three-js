import type { Ball } from './ball';
import { GRAVITY, SIM_DT } from './constants';
import { pressOnMembrane } from './contact';
import type { ArenaLayout } from './layout';
import { Membrane, createSurfaceSample } from './membrane';
import { RAPIER } from './physics';
import { Player, noInput, type PlayerInput } from './player';
import { ROLLER, Roller } from './roller';
import type { RollerSpawner } from './spawner';

/** A ball that drops this far below the arena is gone. */
const FALL_LIMIT = -15;

/**
 * The whole game state that advances in fixed steps: the membrane, the balls
 * on it and the rules that connect them.
 *
 * `loadPhysics()` must have finished before one is created.
 */
export class Simulation {
  readonly membrane: Membrane;
  readonly world: RAPIER.World;
  readonly player: Player;
  /** Enemies currently on, or falling past, the arena. */
  readonly rollers: Roller[] = [];
  /** Optional source of new enemies. */
  spawner: RollerSpawner | null = null;

  /** What the player is asking for. Set it before each step. */
  input: PlayerInput = noInput();
  /** Number of steps taken since the start or the last reset. */
  tick = 0;
  /** How many times the player has dropped off the arena. */
  falls = 0;
  /** How many enemies have gone over the edge. */
  ringOuts = 0;
  /** How many enemies the floor has broken. */
  shattered = 0;

  private readonly balls: Ball[] = [];
  private readonly sample = createSurfaceSample();

  constructor(layout: ArenaLayout) {
    this.membrane = new Membrane(layout, SIM_DT);

    // The engine handles gravity and ball-to-ball collisions. It has no floor:
    // the membrane holds things up through `pressOnMembrane`.
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = SIM_DT;

    this.player = new Player(this.world, 0, 0);
    this.balls.push(this.player.ball);
  }

  /** Simulated time in seconds. */
  get time(): number {
    return this.tick * SIM_DT;
  }

  /**
   * Drives the membrane downwards at a point, with no ball involved. A tool
   * for tests and the debug console; nothing in the game itself calls it.
   *
   * @param impulse strength in N*s; the sign is ignored, a stomp always pushes down
   * @param radius footprint radius in metres
   */
  stomp(x: number, z: number, impulse: number, radius: number): boolean {
    return this.membrane.applyImpulse(x, z, -Math.abs(impulse), radius);
  }

  /** Drops a Roller in above a point on the arena. */
  spawnRoller(x: number, z: number): Roller {
    const floor = this.membrane.sample(x, z, this.sample).height;
    const roller = new Roller(this.world, x, floor + ROLLER.radius + ROLLER.dropHeight, z);
    this.rollers.push(roller);
    this.balls.push(roller.ball);
    return roller;
  }

  step(): void {
    this.spawner?.update(this);
    this.player.update(this.input, this.membrane, SIM_DT);
    for (const roller of this.rollers) roller.update(this.player.ball);

    // Forces are worked out from the state at the start of the step, then the
    // membrane and the balls both advance with them. Each side gets exactly
    // the push the other side gave.
    for (const ball of this.balls) pressOnMembrane(ball, this.membrane, this.sample);
    for (const roller of this.rollers) roller.feel();
    this.membrane.step();
    for (const ball of this.balls) ball.pushForces(SIM_DT);
    this.world.step();
    for (const ball of this.balls) ball.pull();

    if (this.player.ball.y < FALL_LIMIT) {
      this.falls++;
      this.placePlayer();
    }
    for (let i = this.rollers.length - 1; i >= 0; i--) {
      const roller = this.rollers[i];
      if (roller.broken) {
        this.removeRoller(i);
        this.shattered++;
      } else if (roller.ball.y < FALL_LIMIT) {
        this.removeRoller(i);
        this.ringOuts++;
      }
    }
    this.tick++;
  }

  reset(): void {
    while (this.rollers.length > 0) this.removeRoller(this.rollers.length - 1);
    this.spawner?.reset();
    this.ringOuts = 0;
    this.shattered = 0;
    this.membrane.reset();
    this.placePlayer();
    this.input = noInput();
    this.tick = 0;
    this.falls = 0;
  }

  /** Frees the engine's memory. The simulation cannot be used afterwards. */
  dispose(): void {
    this.world.free();
  }

  private removeRoller(index: number): void {
    const [roller] = this.rollers.splice(index, 1);
    this.balls.splice(this.balls.indexOf(roller.ball), 1);
    this.world.removeRigidBody(roller.ball.rigid);
  }

  private placePlayer(): void {
    const ball = this.player.ball;
    this.player.clear();
    ball.place(0, this.membrane.sample(0, 0, this.sample).height + ball.radius, 0);
  }
}
