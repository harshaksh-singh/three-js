import { SIM_HZ } from './constants';
import type { Enemy, EnemyKind } from './enemy';
import { isBoss } from './kinds';
import type { Round } from './rounds';
import type { Simulation } from './simulation';

/**
 * Where the game is in its arc.
 *
 * - ready: nothing has started; the player can roll about freely
 * - intro: a short breath before a round's enemies arrive
 * - fight: enemies are arriving or still alive
 * - cleared: the round is done and the next has not begun
 * - won / lost: over, until restarted
 */
export type Phase = 'ready' | 'intro' | 'fight' | 'cleared' | 'won' | 'lost';

export type Difficulty = 'easy' | 'normal' | 'hard';

/**
 * What each difficulty changes. Threat is how much faster and tougher
 * enemies are than standard: it starts at `base` in round one and has grown
 * by `growth` by the last round.
 */
export const DIFFICULTY: Record<Difficulty, { lives: number; base: number; growth: number }> = {
  easy: { lives: 5, base: 0, growth: 0.5 },
  normal: { lives: 3, base: 0.15, growth: 0.85 },
  hard: { lives: 3, base: 0.4, growth: 1 },
};

export const RULES = {
  lives: 3,
  /** Seconds between a round being announced and its first enemy. */
  introTime: 2.5,
  /** Seconds of quiet after a round is cleared. */
  clearedTime: 3,
  /** Most enemies alive at once. Later arrivals wait their turn. */
  mostAlive: 12,
  /** Distance from the centre at which enemies drop in, metres. */
  spawnRing: 9.5,
  /** Enemies never drop in closer to the player than this, metres. */
  spawnClearance: 5,
};

/** The golden angle. Stepping round a circle by it never lands twice in the same place. */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

interface Pending {
  /** Step of the round on which this enemy is due. */
  due: number;
  kind: EnemyKind;
}

/**
 * Runs the rounds: decides when enemies arrive, notices when a round is
 * cleared, counts lives and calls the game won or lost. It only watches and
 * spawns; it never touches the physics.
 */
export class Director {
  phase: Phase = 'ready';
  /** Index of the current round. */
  round = 0;
  lives = RULES.lives;
  /** Takes effect the next time a game is started. */
  difficulty: Difficulty = 'normal';

  private timer = 0;
  private clock = 0;
  private queue: Pending[] = [];
  private spawned = 0;

  constructor(readonly rounds: readonly Round[]) {
    if (rounds.length === 0) throw new Error('a game needs at least one round');
  }

  /** Enemies of the current round that have not dropped in yet. */
  get waiting(): number {
    return this.queue.length;
  }

  /** Lives a game starts with at the current difficulty. */
  get startingLives(): number {
    return DIFFICULTY[this.difficulty].lives;
  }

  /** How much tougher than standard this round's enemies are. */
  get threat(): number {
    const { base, growth } = DIFFICULTY[this.difficulty];
    const progress = this.rounds.length > 1 ? this.round / (this.rounds.length - 1) : 0;
    return base + growth * progress;
  }

  /** The boss on the arena, if there is one. */
  boss(sim: Simulation): Enemy | null {
    return sim.enemies.find((enemy) => isBoss(enemy.kind)) ?? null;
  }

  /** True while the outcome is settled and nothing more will happen. */
  get over(): boolean {
    return this.phase === 'won' || this.phase === 'lost';
  }

  /** Begins a new game from the first round. */
  start(): void {
    this.round = 0;
    this.lives = this.startingLives;
    this.spawned = 0;
    this.beginIntro();
  }

  /** Back to the state before anything was started. */
  reset(): void {
    this.phase = 'ready';
    this.round = 0;
    this.lives = this.startingLives;
    this.queue = [];
    this.spawned = 0;
  }

  /** Call once per simulation step, before anything else moves. */
  update(sim: Simulation): void {
    switch (this.phase) {
      case 'intro':
        if (--this.timer <= 0) this.beginFight();
        break;

      case 'fight':
        this.clock++;
        while (
          this.queue.length > 0 &&
          this.queue[0].due <= this.clock &&
          sim.enemies.length < RULES.mostAlive
        ) {
          this.spawn(sim, this.queue.shift()!.kind);
        }
        if (this.queue.length === 0 && sim.enemies.length === 0) {
          this.phase = this.round === this.rounds.length - 1 ? 'won' : 'cleared';
          this.timer = Math.round(RULES.clearedTime * SIM_HZ);
        }
        break;

      case 'cleared':
        if (--this.timer <= 0) {
          this.round++;
          this.beginIntro();
        }
        break;

      default:
        break;
    }
  }

  /**
   * Called when the player has gone over the edge.
   *
   * @returns true if the player has a life left and should be put back
   */
  playerFell(): boolean {
    if (this.phase === 'ready' || this.phase === 'won') return true;
    if (this.phase === 'lost') return false;

    this.lives--;
    if (this.lives > 0) return true;
    this.phase = 'lost';
    return false;
  }

  private beginIntro(): void {
    this.phase = 'intro';
    this.timer = Math.round(RULES.introTime * SIM_HZ);
  }

  private beginFight(): void {
    this.phase = 'fight';
    this.clock = 0;
    this.queue = [];
    for (const arrival of this.rounds[this.round].arrivals) {
      for (let n = 0; n < arrival.count; n++) {
        this.queue.push({
          due: Math.round((arrival.after + n * arrival.every) * SIM_HZ),
          kind: arrival.kind,
        });
      }
    }
    this.queue.sort((a, b) => a.due - b.due);
  }

  private spawn(sim: Simulation, kind: EnemyKind): void {
    // Walk round the ring until a spot clear of the player turns up.
    const player = sim.player.ball;
    let x = 0;
    let z = 0;
    for (let attempt = 0; attempt < 8; attempt++) {
      const angle = this.spawned++ * GOLDEN_ANGLE;
      x = Math.cos(angle) * RULES.spawnRing;
      z = Math.sin(angle) * RULES.spawnRing;
      if (Math.hypot(x - player.x, z - player.z) >= RULES.spawnClearance) break;
    }
    // Bosses are tuned by hand and come as they are, whatever the round or difficulty.
    const threat = isBoss(kind) ? 0 : this.threat;
    sim.spawn(kind, x, z, threat);
  }
}
