import type { Ball } from './ball';
import { GRAVITY, SIM_DT, SIM_HZ } from './constants';
import { pressOnMembrane } from './contact';
import type { Director } from './director';
import { DROP_HEIGHT, hardened, type Enemy, type EnemyContext, type EnemyKind } from './enemy';
import { EVENT_LIMIT, type SimEvent } from './events';
import { Hopper } from './hopper';
import { HOPS, TUNING } from './kinds';
import type { ArenaLayout } from './layout';
import { Membrane, createSurfaceSample } from './membrane';
import { RAPIER } from './physics';
import { Player, noInput, type PlayerInput } from './player';
import { Roller } from './roller';

/** A ball that drops this far below the arena is gone. */
const FALL_LIMIT = -15;
/**
 * Steps for which a shockwave from the player stays dangerous. Long enough
 * to cross the arena and come back once off the rim.
 */
const WAVE_STEPS = Math.round(2.2 * SIM_HZ);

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
  readonly enemies: Enemy[] = [];
  /** Runs rounds and lives. Without one the arena is a sandbox with no rules. */
  director: Director | null = null;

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
  private events: SimEvent[] = [];
  private readonly sample = createSurfaceSample();
  private readonly context: EnemyContext;
  private readonly idle = noInput();
  private waveSteps = 0;

  constructor(layout: ArenaLayout) {
    this.membrane = new Membrane(layout, SIM_DT);

    // The engine handles gravity and ball-to-ball collisions. It has no floor:
    // the membrane holds things up through `pressOnMembrane`.
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = SIM_DT;

    this.player = new Player(this.world, 0, 0);
    this.balls.push(this.player.ball);
    this.context = {
      player: this.player,
      membrane: this.membrane,
      sample: createSurfaceSample(),
      waveLive: false,
    };
  }

  /**
   * Hands over everything that has happened since the last call, oldest
   * first, and forgets it. Sound and effects are driven from this.
   */
  drainEvents(): SimEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }

  /** True while a shockwave the player made is still crossing the arena. */
  get waveLive(): boolean {
    return this.waveSteps > 0;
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
    this.waveSteps = WAVE_STEPS;
    return this.membrane.applyImpulse(x, z, -Math.abs(impulse), radius);
  }

  /**
   * Drops an enemy in above a point on the arena.
   *
   * @param threat how much tougher than standard to make it; see `hardened`
   */
  spawn(kind: EnemyKind, x: number, z: number, threat = 0): Enemy {
    const tuning = hardened(TUNING[kind], threat);
    const y = this.membrane.sample(x, z, this.sample).height + tuning.radius + DROP_HEIGHT;

    let enemy: Enemy;
    const hop = HOPS[kind];
    if (hop) {
      const hopper = new Hopper(kind, this.world, tuning, x, y, z);
      hopper.hop = hop;
      enemy = hopper;
    } else {
      enemy = new Roller(kind, this.world, tuning, x, y, z);
    }

    this.enemies.push(enemy);
    this.balls.push(enemy.ball);
    this.report({ type: 'spawn', x, z, kind });
    return enemy;
  }

  step(): void {
    this.director?.update(this);

    // Once the game is lost the ball no longer answers to the keyboard.
    const lost = this.director?.phase === 'lost';
    this.player.update(lost ? this.idle : this.input, this.membrane, SIM_DT);
    if (this.player.madeWave) this.waveSteps = WAVE_STEPS;
    this.context.waveLive = this.waveSteps > 0;
    if (this.waveSteps > 0) this.waveSteps--;
    for (const enemy of this.enemies) enemy.update(this.context);

    // Forces are worked out from the state at the start of the step, then the
    // membrane and the balls both advance with them. Each side gets exactly
    // the push the other side gave.
    for (const ball of this.balls) pressOnMembrane(ball, this.membrane, this.sample);
    for (const enemy of this.enemies) enemy.feel();
    this.collectCues();
    this.membrane.step();
    for (const ball of this.balls) ball.pushForces(SIM_DT);
    this.world.step();
    for (const ball of this.balls) ball.pull();

    if (this.player.ball.y < FALL_LIMIT) {
      this.falls++;
      this.report({ type: 'fall', x: this.player.ball.x, z: this.player.ball.z });
      if (this.director?.playerFell() ?? true) this.placePlayer();
      else this.parkPlayer();
    }
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const enemy = this.enemies[i];
      const { x, z } = enemy.ball;
      if (enemy.broken) {
        this.removeEnemy(i);
        this.shattered++;
        this.report({ type: 'shatter', x, z, kind: enemy.kind });
      } else if (enemy.ball.y < FALL_LIMIT) {
        this.removeEnemy(i);
        this.ringOuts++;
        this.report({ type: 'ringout', x, z, kind: enemy.kind });
      }
    }
    this.tick++;
  }

  reset(): void {
    while (this.enemies.length > 0) this.removeEnemy(this.enemies.length - 1);
    this.director?.reset();
    this.ringOuts = 0;
    this.shattered = 0;
    this.waveSteps = 0;
    this.events = [];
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

  private report(event: SimEvent): void {
    this.events.push(event);
    if (this.events.length > EVENT_LIMIT) this.events.shift();
  }

  /** Turns what the player and the enemies did this step into events. */
  private collectCues(): void {
    const { x, z } = this.player.ball;
    for (const cue of this.player.cues) this.report({ ...cue, x, z });
    this.player.cues.length = 0;

    for (const enemy of this.enemies) {
      for (const type of enemy.cues) {
        this.report({ type, x: enemy.ball.x, z: enemy.ball.z, kind: enemy.kind });
      }
      enemy.cues.length = 0;
    }
  }

  private removeEnemy(index: number): void {
    const [enemy] = this.enemies.splice(index, 1);
    this.balls.splice(this.balls.indexOf(enemy.ball), 1);
    this.world.removeRigidBody(enemy.ball.rigid);
  }

  private placePlayer(): void {
    const ball = this.player.ball;
    this.player.clear();
    ball.rigid.setGravityScale(1, true);
    ball.place(0, this.membrane.sample(0, 0, this.sample).height + ball.radius, 0);
  }

  /** With no lives left the ball is held far below the arena, out of everyone's way. */
  private parkPlayer(): void {
    this.player.clear();
    this.player.ball.place(0, FALL_LIMIT + 1, 0);
    this.player.ball.rigid.setGravityScale(0, true);
  }
}
