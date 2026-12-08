import { SIM_HZ } from './constants';
import type { Simulation } from './simulation';

/** The golden angle. Stepping round a circle by it never lands twice in the same place. */
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/**
 * Keeps a few Rollers on the arena so there is always something to fight.
 * This is a stand-in for proper rounds: no difficulty curve, no end.
 */
export class RollerSpawner {
  private countdown: number;
  private spawned = 0;

  /**
   * @param most Rollers alive at once
   * @param interval seconds between arrivals
   * @param ring distance from the centre at which they drop in, metres
   */
  constructor(
    private readonly most: number,
    private readonly interval: number,
    private readonly ring: number,
  ) {
    this.countdown = Math.round(interval * SIM_HZ);
  }

  /** Call once per simulation step. */
  update(sim: Simulation): void {
    if (sim.rollers.length >= this.most) return;
    if (--this.countdown > 0) return;

    const angle = this.spawned * GOLDEN_ANGLE;
    sim.spawnRoller(Math.cos(angle) * this.ring, Math.sin(angle) * this.ring);
    this.spawned++;
    this.countdown = Math.round(this.interval * SIM_HZ);
  }

  reset(): void {
    this.spawned = 0;
    this.countdown = Math.round(this.interval * SIM_HZ);
  }
}
