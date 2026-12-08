import { nodeCoord } from '../../src/sim/layout';
import type { Material } from '../../src/sim/materials';
import type { Membrane } from '../../src/sim/membrane';

export const DT = 1 / 120;

/** A material that never loses energy, so conservation can be checked exactly. */
export function lossless(speed: number): Material {
  return { name: `lossless-${speed}`, speed, damping: 0 };
}

/**
 * Starts a straight wave front travelling along +x (or -x for a negative
 * speed). The pulse is a Gaussian bump that is the same on every row.
 */
export function launchPulse(
  membrane: Membrane,
  centre: number,
  width: number,
  amplitude: number,
  speed: number,
): void {
  const { size } = membrane;
  for (let z = 1; z < size - 1; z++) {
    for (let x = 1; x < size - 1; x++) {
      const i = z * size + x;
      if (membrane.cells[i] !== 1) continue;
      const offset = nodeCoord(membrane, x) - centre;
      const bump = amplitude * Math.exp(-(offset * offset) / (2 * width * width));
      membrane.height[i] = bump;
      // For a shape g(x - ct) the velocity is -c * g'(x).
      membrane.velocity[i] = ((speed * offset) / (width * width)) * bump;
    }
  }
}

export interface ProfilePoint {
  x: number;
  height: number;
}

/** Heights along the middle row of the grid. */
export function middleRow(membrane: Membrane): ProfilePoint[] {
  const { size } = membrane;
  const z = Math.floor(size / 2);
  const row: ProfilePoint[] = [];
  for (let x = 1; x < size - 1; x++) {
    row.push({ x: nodeCoord(membrane, x), height: membrane.height[z * size + x] });
  }
  return row;
}

/** Where the bulk of a pulse sits, weighted by height squared. */
export function pulseCentre(points: ProfilePoint[]): number {
  let weight = 0;
  let moment = 0;
  for (const p of points) {
    weight += p.height * p.height;
    moment += p.height * p.height * p.x;
  }
  return moment / weight;
}

/** The point with the largest displacement, keeping its sign. */
export function extreme(points: ProfilePoint[]): ProfilePoint {
  return points.reduce((best, p) => (Math.abs(p.height) > Math.abs(best.height) ? p : best));
}

export function run(membrane: Membrane, seconds: number): void {
  const steps = Math.round(seconds / membrane.dt);
  for (let n = 0; n < steps; n++) membrane.step();
}

/** Small repeatable random number generator for tests that need noise. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}
