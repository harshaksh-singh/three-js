import type { Ball } from './ball';
import { GRAVITY, SIM_DT, SIM_HZ } from './constants';
import { pressOnMembrane } from './contact';
import type { Director } from './director';
import { DROP_HEIGHT, Enemy, hardened, type EnemyContext, type EnemyKind } from './enemy';
import { EVENT_LIMIT, type SimEvent } from './events';
import { Hopper } from './hopper';
import { BREACHES, BREACH_RADIUS, HOPS, SPLITS, TUNING } from './kinds';
import { CELL_VOID, nodeCoord, type ArenaLayout } from './layout';
import { Membrane, createSurfaceSample } from './membrane';
import { RAPIER } from './physics';
import { Player, noInput, type PlayerInput } from './player';

/** A ball that drops this far below the arena is gone. */
const FALL_LIMIT = -15;
// Long enough to cross the arena and come back off the rim once.
const WAVE_STEPS = Math.round(2.2 * SIM_HZ);
/** How the pieces of a split enemy fly apart: metres from where it broke, then m/s out and up. */
const SCATTER = { gap: 0.5, speed: 3, lift: 2.5 };

/** Everything that advances in fixed steps. `loadPhysics()` must have finished first. */
export class Simulation {
  readonly membrane: Membrane;
  readonly world: RAPIER.World;
  readonly player: Player;
  readonly enemies: Enemy[] = [];
  /** Runs rounds and lives. Without one the arena is a sandbox with no rules. */
  director: Director | null = null;

  /** Set before each step. */
  input: PlayerInput = noInput();
  tick = 0;
  falls = 0;
  ringOuts = 0;
  shattered = 0;
  parries = 0;
  /** Enemies the shockwave that is live now has taken. */
  chain = 0;

  private readonly balls: Ball[] = [];
  private events: SimEvent[] = [];
  private readonly sample = createSurfaceSample();
  private readonly context: EnemyContext;
  private readonly idle = noInput();
  private waveSteps = 0;

  /** Distance from the centre at which enemies drop in, metres. */
  readonly spawnRing: number;
  private readonly start: { x: number; z: number };

  /**
   * @param options where the player starts, and how far out enemies drop in;
   *   the defaults suit an arena centred on the origin
   */
  constructor(
    layout: ArenaLayout,
    options: { start?: { x: number; z: number }; spawnRing?: number } = {},
  ) {
    this.start = options.start ?? { x: 0, z: 0 };
    this.spawnRing = options.spawnRing ?? 9.5;
    this.membrane = new Membrane(layout, SIM_DT);

    // The engine handles gravity and ball-to-ball collisions. It has no floor:
    // the membrane holds things up through `pressOnMembrane`.
    this.world = new RAPIER.World({ x: 0, y: -GRAVITY, z: 0 });
    this.world.timestep = SIM_DT;

    this.player = new Player(this.world, this.start.x, this.start.z);
    this.balls.push(this.player.ball);
    this.context = {
      player: this.player,
      membrane: this.membrane,
      sample: createSurfaceSample(),
      waveLive: false,
    };
  }

  /** Returns everything that has happened since the last call, and forgets it. */
  drainEvents(): SimEvent[] {
    const events = this.events;
    this.events = [];
    return events;
  }

  get waveLive(): boolean {
    return this.waveSteps > 0;
  }

  get time(): number {
    return this.tick * SIM_DT;
  }

  /** Hits the membrane directly, with no ball. For tests and the debug console. */
  stomp(x: number, z: number, impulse: number, radius: number): boolean {
    this.waveSteps = WAVE_STEPS;
    this.chain = 0;
    return this.membrane.applyImpulse(x, z, -Math.abs(impulse), radius);
  }

  /** Drops an enemy in. `threat` makes it tougher; see `hardened`. */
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
      enemy = new Enemy(kind, this.world, tuning, x, y, z);
    }
    enemy.threat = threat;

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
    if (this.player.madeWave) {
      this.waveSteps = WAVE_STEPS;
      this.chain = 0;
    }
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
    for (const enemy of this.enemies) this.breachRim(enemy);
    this.reportTear();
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
      if (enemy.broken) {
        this.takeDown(i, false);
        this.split(enemy);
      } else if (enemy.ball.y < FALL_LIMIT) {
        this.takeDown(i, true);
      }
    }
    this.tick++;
  }

  /** Takes every enemy off the arena without counting any of them as broken. */
  clearEnemies(): void {
    while (this.enemies.length > 0) this.removeEnemy(this.enemies.length - 1);
  }

  reset(): void {
    this.clearEnemies();
    this.director?.reset();
    this.ringOuts = 0;
    this.shattered = 0;
    this.parries = 0;
    this.chain = 0;
    this.waveSteps = 0;
    this.events = [];
    this.membrane.reset();
    this.placePlayer();
    this.input = noInput();
    this.tick = 0;
    this.falls = 0;
  }

  private report(event: SimEvent): void {
    this.events.push(event);
    if (this.events.length > EVENT_LIMIT) this.events.shift();
  }

  /** One event for everything the membrane's last step tore, however many nodes that was. */
  private reportTear(): void {
    const { torn, size } = this.membrane;
    if (torn.length === 0) return;

    let x = 0;
    let z = 0;
    for (const i of torn) {
      x += nodeCoord(this.membrane, i % size);
      z += nodeCoord(this.membrane, Math.floor(i / size));
    }
    this.report({ type: 'tear', x: x / torn.length, z: z / torn.length });
  }

  private collectCues(): void {
    const { x, z } = this.player.ball;
    for (const cue of this.player.cues) this.report({ ...cue, x, z });
    this.player.cues.length = 0;

    for (const enemy of this.enemies) {
      for (const type of enemy.cues) {
        this.report({ type, x: enemy.ball.x, z: enemy.ball.z, kind: enemy.kind });
        if (type === 'parry') {
          this.parries++;
          this.director?.parried();
        }
      }
      enemy.cues.length = 0;
    }
  }

  private takeDown(index: number, ringOut: boolean): void {
    const enemy = this.enemies[index];
    const { x, z } = enemy.ball;
    this.removeEnemy(index);
    if (ringOut) this.ringOuts++;
    else this.shattered++;

    // Something that goes with no wave about (rammed itself off the edge, say) is no chain.
    this.chain = this.context.waveLive ? this.chain + 1 : 1;
    this.director?.enemyDown(enemy.kind, ringOut, this.chain);
    this.report({ type: ringOut ? 'ringout' : 'shatter', x, z, kind: enemy.kind });
    if (this.chain > 1) this.report({ type: 'chain', x, z, count: this.chain });
  }

  /** Scatters whatever a broken enemy leaves behind. The pieces are as hardened as it was. */
  private split(enemy: Enemy): void {
    const pieces = SPLITS[enemy.kind];
    if (!pieces) return;

    const { x, z } = enemy.ball;
    const turn = Math.atan2(z, x);
    for (let n = 0; n < pieces.count; n++) {
      const angle = turn + (n / pieces.count) * Math.PI * 2;
      const dx = Math.cos(angle);
      const dz = Math.sin(angle);
      const piece = this.spawn(
        pieces.into,
        x + dx * SCATTER.gap,
        z + dz * SCATTER.gap,
        enemy.threat,
      );
      const mass = piece.ball.mass;
      piece.ball.kick(dx * SCATTER.speed * mass, SCATTER.lift * mass, dz * SCATTER.speed * mass);
    }
  }

  /**
   * A boss worn down far enough knocks out a stretch of rim: first the one furthest from
   * it, then a quarter of the way round from there.
   */
  private breachRim(enemy: Enemy): void {
    const marks = BREACHES[enemy.kind];
    if (!marks || enemy.broken || enemy.breaches >= marks.length) return;
    if (enemy.plates > marks[enemy.breaches]) return;

    // Never the near side, so the hole cannot open under the boss itself.
    const angle = Math.atan2(-enemy.ball.z, -enemy.ball.x) + enemy.breaches * (Math.PI / 2);
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    enemy.breaches++;

    // Come in from outside the grid until something solid turns up: that is the outer edge.
    const { membrane, sample } = this;
    const step = membrane.spacing / 2;
    for (let reach = (membrane.size * membrane.spacing) / 2; reach > 0; reach -= step) {
      if (membrane.sample(dx * reach, dz * reach, sample).cell === CELL_VOID) continue;
      membrane.breach(dx * reach, dz * reach, BREACH_RADIUS);
      this.report({ type: 'breach', x: dx * reach, z: dz * reach });
      return;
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
    const { x, z } = this.start;
    ball.place(x, this.membrane.sample(x, z, this.sample).height + ball.radius, z);
  }

  /** With no lives left the ball is held far below the arena, out of everyone's way. */
  private parkPlayer(): void {
    this.player.clear();
    this.player.ball.place(0, FALL_LIMIT + 1, 0);
    this.player.ball.rigid.setGravityScale(0, true);
  }
}
