import { describe, expect, it } from 'vitest';
import { THE_DRUM } from '../../src/sim/arenas';
import { SIM_HZ } from '../../src/sim/constants';
import { Director, POINTS, RULES } from '../../src/sim/director';
import type { Enemy } from '../../src/sim/enemy';
import { ROLLER } from '../../src/sim/kinds';
import { drumLayout } from '../../src/sim/layout';
import { PLAYER } from '../../src/sim/player';
import { Simulation } from '../../src/sim/simulation';
import { distance, run, withEnemy } from './enemyHelpers';

// Far enough out that the enemy is still on its way in when it is ready to ram.
const FAR = 9.5;

/** Steps until a ram is a few hundredths of a second from landing. */
function waitForRam(sim: Simulation, enemy: Enemy): void {
  for (let n = 0; n < 8 * SIM_HZ; n++) {
    if (enemy.state === 'dash' && distance(sim, enemy) < 2.2) return;
    sim.step();
  }
  throw new Error('the enemy never rammed');
}

/** Speed at which the enemy is leaving the player. Negative while it closes in. */
function partingSpeed(sim: Simulation, enemy: Enemy): number {
  const dx = enemy.ball.x - sim.player.ball.x;
  const dz = enemy.ball.z - sim.player.ball.z;
  return (enemy.ball.vx * dx + enemy.ball.vz * dz) / Math.hypot(dx, dz);
}

describe('a parry', () => {
  it('turns a ram back when the anchor drops just before it lands', () => {
    const { sim, enemy } = withEnemy('roller', FAR);
    waitForRam(sim, enemy);
    sim.drainEvents();
    sim.input.anchor = true;
    run(sim, 0.3);

    expect(sim.parries).toBe(1);
    expect(sim.player.staggered).toBe(false);
    expect(enemy.dazed).toBe(true);
    expect(partingSpeed(sim, enemy)).toBeGreaterThan(2);
    expect(sim.drainEvents().filter((event) => event.type === 'parry')).toHaveLength(1);
  });

  it('leaves the player where they stood', () => {
    const { sim, enemy } = withEnemy('roller', FAR);
    waitForRam(sim, enemy);
    const { x, z } = sim.player.ball;
    sim.input.anchor = true;
    run(sim, 0.3);

    expect(Math.hypot(sim.player.ball.x - x, sim.player.ball.z - z)).toBeLessThan(0.15);
    expect(sim.drainEvents().some((event) => event.type === 'hit')).toBe(false);
  });

  it('is not given for an anchor that was already down', () => {
    const { sim, enemy } = withEnemy('roller', FAR);
    sim.input.anchor = true;
    waitForRam(sim, enemy);
    run(sim, 0.3);

    expect(sim.parries).toBe(0);
    expect(enemy.dazed).toBe(false);
    // The anchor still does its ordinary job.
    expect(sim.player.staggered).toBe(false);
  });

  it('is not given with no anchor at all', () => {
    const { sim, enemy } = withEnemy('roller', FAR);
    waitForRam(sim, enemy);
    run(sim, 0.3);

    expect(sim.parries).toBe(0);
    expect(sim.player.staggered).toBe(true);
  });

  it('hands back some energy', () => {
    const { sim, enemy } = withEnemy('roller', FAR);
    waitForRam(sim, enemy);
    sim.player.energy = 0.3;
    sim.input.anchor = true;
    run(sim, 0.3);

    expect(sim.player.energy).toBeGreaterThan(0.3 + PLAYER.parryRefund - 0.12);
    expect(sim.player.energy).toBeLessThan(0.3 + PLAYER.parryRefund);
  });

  it('leaves the enemy dazed for twice as long as a ram that lands', () => {
    const { sim, enemy } = withEnemy('roller', FAR);
    waitForRam(sim, enemy);
    sim.input.anchor = true;
    run(sim, 0.2);
    sim.input.anchor = false;
    expect(enemy.state).toBe('recover');

    let steps = 0;
    while (enemy.dazed && steps < 10 * SIM_HZ) {
      sim.step();
      steps++;
    }
    const seconds = steps / SIM_HZ + 0.2;
    expect(seconds).toBeGreaterThan(ROLLER.ramRecover * 2 - 0.3);
    expect(seconds).toBeLessThan(ROLLER.ramRecover * 2 + 0.1);
    expect(enemy.state).toBe('chase');
  });

  it('works on a boss too', () => {
    const { sim, enemy } = withEnemy('warden', FAR);
    waitForRam(sim, enemy);
    sim.input.anchor = true;
    run(sim, 0.3);

    expect(sim.parries).toBe(1);
    expect(enemy.dazed).toBe(true);
    expect(enemy.plates).toBe(enemy.tuning.plates);
  });
});

describe('the parry window', () => {
  function still(): Simulation {
    const sim = new Simulation(drumLayout(THE_DRUM));
    run(sim, 1);
    return sim;
  }

  it('opens when the anchor drops and shuts a moment later', () => {
    const sim = still();
    expect(sim.player.parrying).toBe(false);
    sim.input.anchor = true;
    run(sim, 0.05);
    expect(sim.player.parrying).toBe(true);

    run(sim, PLAYER.parryWindow);
    expect(sim.player.anchored).toBe(true);
    expect(sim.player.parrying).toBe(false);
  });

  it('shuts at once when the anchor is lifted', () => {
    const sim = still();
    sim.input.anchor = true;
    run(sim, 0.05);
    sim.input.anchor = false;
    run(sim, 0.02);
    expect(sim.player.parrying).toBe(false);
  });

  it('does not open for an anchor mashed on and off', () => {
    const sim = still();
    sim.input.anchor = true;
    run(sim, 0.05);
    sim.input.anchor = false;
    run(sim, 0.1);
    sim.input.anchor = true;
    run(sim, 0.05);

    expect(sim.player.anchored).toBe(true);
    expect(sim.player.parrying).toBe(false);
  });

  it('opens again after the anchor has been up for a while', () => {
    const sim = still();
    sim.input.anchor = true;
    run(sim, 0.05);
    sim.input.anchor = false;
    run(sim, PLAYER.parryRest + 0.05);
    sim.input.anchor = true;
    run(sim, 0.05);
    expect(sim.player.parrying).toBe(true);
  });

  it('is ready straight after a respawn', () => {
    const sim = still();
    sim.input.anchor = true;
    run(sim, 0.05);
    sim.reset();
    run(sim, 0.5);
    sim.input.anchor = true;
    run(sim, 0.05);
    expect(sim.player.parrying).toBe(true);
  });
});

describe('scoring a parry', () => {
  it('is worth points during a fight', () => {
    const sim = new Simulation(drumLayout(THE_DRUM));
    const director = new Director([
      { title: 'one', arrivals: [{ after: 0, kind: 'roller', count: 1, every: 1 }] },
    ]);
    sim.director = director;
    director.start();
    run(sim, RULES.introTime + 0.1);

    waitForRam(sim, sim.enemies[0]);
    sim.input.anchor = true;
    run(sim, 0.3);
    expect(director.score).toBe(POINTS.parry);
  });

  it('is worth nothing outside one', () => {
    const director = new Director([{ title: 'one', arrivals: [] }]);
    director.parried();
    expect(director.score).toBe(0);
  });
});
