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
  /** How hard the membrane is pushing on the ball, in newtons. */
  support: number;
  /** How far a stomp is charged, 0 to 1. */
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
  /** Round number, counting from 1. */
  round: number;
  lives: number;
  /** Enemies of this round still to arrive. */
  waiting: number;
  difficulty: Difficulty;
  /** Plates the boss has left, or null when there is no boss on the arena. */
  bossPlates: number | null;
}

export interface PerfSnapshot {
  fps: number;
  /** Longest recent frame, in milliseconds. */
  worstFrameMs: number;
  /** Time the game's own code takes per frame, in milliseconds. */
  scriptMs: number;
  /** Share of full resolution being rendered. */
  renderScale: number;
  /** Average cost of one simulation step, in milliseconds. */
  stepMs: number;
}

/**
 * A small handle on the running simulation, reachable from the browser
 * console as `window.taut`. The end-to-end tests drive the game through it.
 */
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
  audio(): AudioSnapshot;
  perf(): PerfSnapshot;
  /** Overrides the keyboard until `release()` is called. */
  hold(input: Partial<PlayerInput>): void;
  release(): void;
}

declare global {
  interface Window {
    taut: DebugApi;
  }
}

/**
 * @returns a function that gives the input forced through `hold`, or null
 *   while the keyboard is in charge
 */
export function installDebugApi(
  sim: Simulation,
  audio: AudioEngine,
  perf: () => PerfSnapshot,
): () => Partial<PlayerInput> | null {
  let forced: Partial<PlayerInput> | null = null;

  window.taut = {
    tick: () => sim.tick,
    energy: () => sim.membrane.energy().total,
    peak: () => sim.membrane.peakHeight(),
    stomp: (x, z, impulse, radius) => sim.stomp(x, z, impulse, radius),
    sample: (x, z) => sim.membrane.sample(x, z, createSurfaceSample()),
    player: () => {
      const { x, y, z, speed, grounded, support } = sim.player.ball;
      const { charge, anchored, staggered } = sim.player;
      return { x, y, z, speed, grounded, support, charge, anchored, staggered };
    },
    enemies: () =>
      sim.enemies.map(({ kind, state, plates, ball, load }) => ({
        kind,
        state,
        plates,
        x: ball.x,
        y: ball.y,
        z: ball.z,
        load,
      })),
    spawn: (kind, x, z) => void sim.spawn(kind, x, z),
    score: () => ({ shattered: sim.shattered, ringOuts: sim.ringOuts, falls: sim.falls }),
    game: () => ({
      phase: sim.director?.phase ?? 'ready',
      round: (sim.director?.round ?? 0) + 1,
      lives: sim.director?.lives ?? 0,
      waiting: sim.director?.waiting ?? 0,
      difficulty: sim.director?.difficulty ?? 'normal',
      bossPlates: sim.director?.boss(sim)?.plates ?? null,
    }),
    audio: () => audio.snapshot(),
    perf,
    hold: (input) => (forced = input),
    release: () => (forced = null),
  };

  return () => forced;
}
