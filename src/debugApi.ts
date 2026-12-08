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
  /** Positions of the Rollers currently alive. */
  rollers(): { x: number; y: number; z: number; load: number }[];
  spawnRoller(x: number, z: number): void;
  score(): { shattered: number; ringOuts: number; falls: number };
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
export function installDebugApi(sim: Simulation): () => Partial<PlayerInput> | null {
  let forced: Partial<PlayerInput> | null = null;

  window.taut = {
    tick: () => sim.tick,
    energy: () => sim.membrane.energy().total,
    peak: () => sim.membrane.peakHeight(),
    stomp: (x, z, impulse, radius) => sim.stomp(x, z, impulse, radius),
    sample: (x, z) => sim.membrane.sample(x, z, createSurfaceSample()),
    player: () => {
      const { x, y, z, speed, grounded, support } = sim.player.ball;
      const { charge, anchored } = sim.player;
      return { x, y, z, speed, grounded, support, charge, anchored };
    },
    rollers: () => sim.rollers.map(({ ball, load }) => ({ x: ball.x, y: ball.y, z: ball.z, load })),
    spawnRoller: (x, z) => void sim.spawnRoller(x, z),
    score: () => ({ shattered: sim.shattered, ringOuts: sim.ringOuts, falls: sim.falls }),
    hold: (input) => (forced = input),
    release: () => (forced = null),
  };

  return () => forced;
}
