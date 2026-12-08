import { SIM_DT } from './constants';
import type { ArenaLayout } from './layout';
import { Membrane } from './membrane';

/**
 * The whole game state that advances in fixed steps. For now that is only the
 * membrane; bodies and rules join it later and step in the same loop.
 */
export class Simulation {
  readonly membrane: Membrane;
  /** Number of steps taken since the start or the last reset. */
  tick = 0;

  constructor(layout: ArenaLayout) {
    this.membrane = new Membrane(layout, SIM_DT);
  }

  /** Simulated time in seconds. */
  get time(): number {
    return this.tick * SIM_DT;
  }

  /**
   * Drives the membrane downwards at a point.
   *
   * @param impulse strength in N*s; the sign is ignored, a stomp always pushes down
   * @param radius footprint radius in metres
   */
  stomp(x: number, z: number, impulse: number, radius: number): boolean {
    return this.membrane.applyImpulse(x, z, -Math.abs(impulse), radius);
  }

  step(): void {
    this.membrane.step();
    this.tick++;
  }

  reset(): void {
    this.membrane.reset();
    this.tick = 0;
  }
}
