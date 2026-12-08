import { createSurfaceSample, type SurfaceSample } from './sim/membrane';
import type { Simulation } from './sim/simulation';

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
}

declare global {
  interface Window {
    taut: DebugApi;
  }
}

export function installDebugApi(sim: Simulation): void {
  window.taut = {
    tick: () => sim.tick,
    energy: () => sim.membrane.energy().total,
    peak: () => sim.membrane.peakHeight(),
    stomp: (x, z, impulse, radius) => sim.stomp(x, z, impulse, radius),
    sample: (x, z) => sim.membrane.sample(x, z, createSurfaceSample()),
  };
}
