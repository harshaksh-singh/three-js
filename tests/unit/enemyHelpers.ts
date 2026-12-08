import { THE_DRUM } from '../../src/sim/arenas';
import { SIM_DT } from '../../src/sim/constants';
import type { Enemy, EnemyKind, EnemyTuning } from '../../src/sim/enemy';
import { HOPPER } from '../../src/sim/hopper';
import { drumLayout, type DrumOptions } from '../../src/sim/layout';
import { ROLLER } from '../../src/sim/roller';
import { Simulation } from '../../src/sim/simulation';

export function run(sim: Simulation, seconds: number, eachStep?: (step: number) => void): void {
  for (let n = 0; n < Math.round(seconds / SIM_DT); n++) {
    eachStep?.(n);
    sim.step();
  }
}

/**
 * A wide drum with an unbroken rim. Its edge is far enough away that a wave's
 * reflection does not come back during a short test, which makes it the place
 * to look at one wave at a time.
 */
export const OPEN_FLOOR: DrumOptions = { size: 128, spacing: 0.32, radius: 19, rimWidth: 0.9 };

/** A settled arena with one enemy dropped in. */
export function withEnemy(
  kind: EnemyKind,
  x: number,
  z = 0,
  arena: DrumOptions = THE_DRUM,
): { sim: Simulation; enemy: Enemy } {
  const sim = new Simulation(drumLayout(arena));
  run(sim, 3);
  return { sim, enemy: sim.spawn(kind, x, z) };
}

/** Changes enemy tuning for the length of one test and puts it back afterwards. */
function withTuning<T>(changes: Partial<EnemyTuning>, body: () => T): T {
  const saved = [ROLLER, HOPPER].map((tuning) => ({ ...tuning }));
  Object.assign(ROLLER, changes);
  Object.assign(HOPPER, changes);
  try {
    return body();
  } finally {
    Object.assign(ROLLER, saved[0]);
    Object.assign(HOPPER, saved[1]);
  }
}

/** Enemies neither steer nor ram, so only the floor moves them. */
export function limp<T>(body: () => T): T {
  return withTuning({ accel: 0, ramRange: 0 }, body);
}

/** Enemies chase but never ram. */
export function tame<T>(body: () => T): T {
  return withTuning({ ramRange: 0 }, body);
}

/** Enemies cannot be shattered, to look at something else. */
export function unbreakable<T>(body: () => T): T {
  return withTuning({ breakingLoad: Infinity }, body);
}

export function distance(sim: Simulation, enemy: Enemy): number {
  return Math.hypot(enemy.ball.x - sim.player.ball.x, enemy.ball.z - sim.player.ball.z);
}
