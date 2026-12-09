import type { AudioEngine, AudioSnapshot } from './audio/engine';
import type { Difficulty, Phase } from './sim/director';
import type { EnemyKind, EnemyState } from './sim/enemy';
import { createSurfaceSample, type SurfaceSample } from './sim/membrane';
import type { PlayerInput } from './sim/player';
import type { Simulation } from './sim/simulation';

export interface PlayerSnapshot {
  x: number;
  y: number;
  z: number;
  speed: number;
  grounded: boolean;
  /** Newtons. */
  support: number;
  /** 0 to 1. */
  charge: number;
  anchored: boolean;
  staggered: boolean;
}

export interface EnemySnapshot {
  kind: EnemyKind;
  state: EnemyState;
  plates: number;
  x: number;
  y: number;
  z: number;
  load: number;
}

export interface GameSnapshot {
  phase: Phase;
  /** Counting from 1. */
  round: number;
  lives: number;
  waiting: number;
  difficulty: Difficulty;
  score: number;
  /** Upgrades on offer, while one is being chosen. */
  choices: string[];
  /** Null when there is no boss on the arena. */
  bossPlates: number | null;
}

export interface PerfSnapshot {
  fps: number;
  /** Milliseconds. */
  worstFrameMs: number;
  /** Milliseconds the game's own code takes per frame. */
  scriptMs: number;
  /** Share of full resolution. */
  renderScale: number;
  /** Milliseconds per simulation step. */
  stepMs: number;
}

/** Reachable from the console as `window.slamwave`. The browser tests drive the game through it. */
export interface DebugApi {
  tick(): number;
  energy(): number;
  peak(): number;
  stomp(x: number, z: number, impulse: number, radius: number): boolean;
  sample(x: number, z: number): SurfaceSample;
  player(): PlayerSnapshot;
  enemies(): EnemySnapshot[];
  spawn(kind: EnemyKind, x: number, z: number): void;
  score(): { shattered: number; ringOuts: number; falls: number };
  game(): GameSnapshot;
  /** Breaks every enemy on the arena at once. */
  breakAll(): void;
  /** Leaves every enemy with at most this many plates. */
  wound(plates: number): void;
  /** Id of the arena in play. */
  arena(): string;
  audio(): AudioSnapshot;
  perf(): PerfSnapshot;
  /** Overrides the keyboard until `release()` is called. */
  hold(input: Partial<PlayerInput>): void;
  release(): void;
}

declare global {
  interface Window {
    slamwave: DebugApi;
  }
}

/** @returns the input forced through `hold`, or null while the keyboard is in charge */
export function installDebugApi(
  current: () => Simulation,
  arena: () => string,
  audio: AudioEngine,
  perf: () => PerfSnapshot,
): () => Partial<PlayerInput> | null {
  let forced: Partial<PlayerInput> | null = null;

  window.slamwave = {
    tick: () => current().tick,
    energy: () => current().membrane.energy().total,
    peak: () => current().membrane.peakHeight(),
    stomp: (x, z, impulse, radius) => current().stomp(x, z, impulse, radius),
    sample: (x, z) => current().membrane.sample(x, z, createSurfaceSample()),
    player: () => {
      const { x, y, z, speed, grounded, support } = current().player.ball;
      const { charge, anchored, staggered } = current().player;
      return { x, y, z, speed, grounded, support, charge, anchored, staggered };
    },
    enemies: () =>
      current().enemies.map(({ kind, state, plates, ball, load }) => ({
        kind,
        state,
        plates,
        x: ball.x,
        y: ball.y,
        z: ball.z,
        load,
      })),
    spawn: (kind, x, z) => void current().spawn(kind, x, z),
    score: () => ({
      shattered: current().shattered,
      ringOuts: current().ringOuts,
      falls: current().falls,
    }),
    game: () => ({
      phase: current().director?.phase ?? 'ready',
      round: (current().director?.round ?? 0) + 1,
      lives: current().director?.lives ?? 0,
      waiting: current().director?.waiting ?? 0,
      difficulty: current().director?.difficulty ?? 'normal',
      score: current().director?.score ?? 0,
      choices: [...(current().director?.choices ?? [])],
      bossPlates: current().director?.boss(current())?.plates ?? null,
    }),
    breakAll: () => {
      for (const enemy of current().enemies) enemy.broken = true;
    },
    wound: (plates) => {
      for (const enemy of current().enemies) enemy.plates = Math.min(enemy.plates, plates);
    },
    arena,
    audio: () => audio.snapshot(),
    perf,
    hold: (input) => (forced = input),
    release: () => (forced = null),
  };

  return () => forced;
}
