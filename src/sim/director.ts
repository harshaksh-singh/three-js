import { SIM_HZ } from './constants';
import type { Enemy, EnemyKind } from './enemy';
import { isBoss } from './kinds';
import type { Round } from './rounds';
import type { Simulation } from './simulation';
import {
  boostsFor,
  noLevels,
  offerUpgrades,
  type Boosts,
  type Levels,
  type UpgradeId,
} from './upgrades';

/**
 * Where the game is in its arc.
 *
 * - ready: nothing has started; the player can roll about freely
 * - intro: a short breath before a round's enemies arrive
 * - fight: enemies are arriving or still alive
 * - cleared: the round is done and the next has not begun
 * - upgrade: waiting for the player to pick an upgrade
 * - won / lost: over, until restarted
 */
export type Phase = 'ready' | 'intro' | 'fight' | 'cleared' | 'upgrade' | 'won' | 'lost';

export type Difficulty = 'easy' | 'normal' | 'hard';

/**
 * Threat is how much tougher enemies are: `base` in round one, plus `growth` by the last.
 * `points` scales the score, so a harder game is worth more.
 */
export const DIFFICULTY: Record<
  Difficulty,
  { lives: number; base: number; growth: number; points: number }
> = {
  easy: { lives: 5, base: 0, growth: 0.5, points: 0.5 },
  normal: { lives: 3, base: 0.15, growth: 0.85, points: 1 },
  hard: { lives: 3, base: 0.4, growth: 1, points: 1.5 },
};

export const POINTS = {
  enemy: {
    roller: 100,
    hopper: 150,
    brute: 300,
    splitter: 200,
    mite: 60,
    warden: 2500,
    tyrant: 6000,
  } as Record<EnemyKind, number>,
  /** Knocking something off the arena is harder than breaking it, and worth more. */
  ringOutBonus: 1.5,
  /** Added for each enemy after the first that the same shockwave takes. */
  chainBonus: 0.5,
  /** The bonus stops growing after this many. */
  chainLimit: 5,
  parry: 75,
  /** Per round cleared, times the round's number. */
  round: 250,
  /** Per life left at the end of a won game. */
  life: 1500,
};

export const RULES = {
  lives: 3,
  /** Seconds. */
  introTime: 2.5,
  /** Seconds. */
  clearedTime: 3,
  /** Later arrivals wait. */
  mostAlive: 12,
  /** Metres from the player. */
  spawnClearance: 5,
};

/** The golden angle. Stepping round a circle by it never lands twice in the same place. */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

interface Pending {
  due: number;
  kind: EnemyKind;
}

/** Runs rounds and lives. It only watches and spawns; it never touches the physics. */
export class Director {
  phase: Phase = 'ready';
  round = 0;
  lives = RULES.lives;
  /** Takes effect the next time a game is started. */
  difficulty: Difficulty = 'normal';
  score = 0;
  /** Most enemies taken by a single shockwave this game. */
  bestChain = 0;
  /** How many times each upgrade has been taken this game. */
  levels: Levels = noLevels();
  /** The upgrades on offer while the phase is `upgrade`. */
  choices: UpgradeId[] = [];

  private timer = 0;
  private clock = 0;
  private queue: Pending[] = [];
  private spawned = 0;
  private boosts: Boosts = boostsFor(noLevels());
  private seed = 1;

  constructor(readonly rounds: readonly Round[]) {
    if (rounds.length === 0) throw new Error('a game needs at least one round');
  }

  get waiting(): number {
    return this.queue.length;
  }

  get startingLives(): number {
    return DIFFICULTY[this.difficulty].lives;
  }

  get threat(): number {
    const { base, growth } = DIFFICULTY[this.difficulty];
    const progress = this.rounds.length > 1 ? this.round / (this.rounds.length - 1) : 0;
    return base + growth * progress;
  }

  boss(sim: Simulation): Enemy | null {
    return sim.enemies.find((enemy) => isBoss(enemy.kind)) ?? null;
  }

  get over(): boolean {
    return this.phase === 'won' || this.phase === 'lost';
  }

  start(): void {
    this.clear();
    this.beginIntro();
  }

  reset(): void {
    this.clear();
    this.phase = 'ready';
  }

  /**
   * Takes one of the upgrades on offer and moves on to the next round.
   *
   * @returns false if there is nothing to choose, or no such choice
   */
  choose(index: number): boolean {
    const id = this.phase === 'upgrade' ? this.choices[index] : undefined;
    if (!id) return false;

    this.levels[id]++;
    this.boosts = boostsFor(this.levels);
    if (id === 'secondWind') this.lives++;
    this.choices = [];
    this.round++;
    this.beginIntro();
    return true;
  }

  /**
   * Called when an enemy has gone, one way or the other.
   *
   * @param chain how many the current shockwave has taken, this one included
   */
  enemyDown(kind: EnemyKind, ringOut: boolean, chain = 1): void {
    if (this.phase !== 'fight') return;
    this.bestChain = Math.max(this.bestChain, chain);
    const bonus = 1 + POINTS.chainBonus * (Math.min(chain, POINTS.chainLimit) - 1);
    this.award(POINTS.enemy[kind] * (ringOut ? POINTS.ringOutBonus : 1) * bonus);
  }

  parried(): void {
    if (this.phase === 'fight') this.award(POINTS.parry);
  }

  update(sim: Simulation): void {
    sim.player.boosts = this.boosts;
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
          this.award(POINTS.round * (this.round + 1));
          if (this.round === this.rounds.length - 1) {
            this.award(POINTS.life * this.lives);
            this.phase = 'won';
          } else {
            this.phase = 'cleared';
            this.timer = Math.round(RULES.clearedTime * SIM_HZ);
          }
        }
        break;

      case 'cleared':
        if (--this.timer <= 0) {
          this.choices = offerUpgrades(this.levels, () => this.random());
          if (this.choices.length > 0) {
            this.phase = 'upgrade';
          } else {
            // Everything is already at its limit: nothing to pick, straight on.
            this.round++;
            this.beginIntro();
          }
        }
        break;

      default:
        break;
    }
  }

  /** Returns true if the player has a life left and should be put back. */
  playerFell(): boolean {
    if (this.phase === 'ready' || this.phase === 'won') return true;
    if (this.phase === 'lost') return false;

    this.lives--;
    if (this.lives > 0) return true;
    this.phase = 'lost';
    return false;
  }

  private clear(): void {
    this.round = 0;
    this.lives = this.startingLives;
    this.score = 0;
    this.bestChain = 0;
    this.levels = noLevels();
    this.boosts = boostsFor(this.levels);
    this.choices = [];
    this.queue = [];
    this.spawned = 0;
    this.seed = 1;
  }

  private award(points: number): void {
    this.score += Math.round(points * DIFFICULTY[this.difficulty].points);
  }

  /** A small repeatable generator, so the same game offers the same upgrades. */
  private random(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 0x100000000;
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
      x = Math.cos(angle) * sim.spawnRing;
      z = Math.sin(angle) * sim.spawnRing;
      if (Math.hypot(x - player.x, z - player.z) >= RULES.spawnClearance) break;
    }
    // Bosses are tuned by hand and come as they are, whatever the round or difficulty.
    const threat = isBoss(kind) ? 0 : this.threat;
    sim.spawn(kind, x, z, threat);
  }
}
