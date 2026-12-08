import { describe, expect, it } from 'vitest';
import type { Hopper } from '../../src/sim/hopper';
import { BRUTE, HOPS, ROLLER, TYRANT, WARDEN, isBoss } from '../../src/sim/kinds';
import type { Simulation } from '../../src/sim/simulation';
import { distance, limp, run, tame, withEnemy } from './enemyHelpers';

const fullStomp = (sim: Simulation) => (n: number) => (sim.input.stomp = n < 125);

/** Stomps at full charge again and again, waiting for energy in between. */
function keepStomping(sim: Simulation, seconds: number): void {
  run(sim, seconds, () => {
    const ready = sim.player.energy >= 0.75 || sim.player.charge > 0;
    sim.input.stomp = ready && sim.player.charge < 1;
  });
}

describe('plates', () => {
  it('lets a Brute take one hard hit and break on the second', () => {
    limp(() => {
      const { sim, enemy } = withEnemy('brute', 3.5);
      run(sim, 2);
      expect(enemy.plates).toBe(2);

      run(sim, 2.5, fullStomp(sim));
      expect(enemy.plates).toBe(1);
      expect(enemy.broken).toBe(false);
      expect(sim.enemies).toContain(enemy);

      keepStomping(sim, 8);
      expect(sim.shattered).toBe(1);
    });
  });

  it('takes only one plate per hit, however hard', () => {
    limp(() => {
      const { sim, enemy } = withEnemy('warden', 3.5);
      run(sim, 2);
      // Far more than enough to pass its limit, for a good many steps in a row.
      sim.stomp(enemy.ball.x - 2, enemy.ball.z, 900, 1.5);
      run(sim, 0.5);
      expect(enemy.plates).toBe(WARDEN.plates - 1);
      expect(enemy.guarded).toBe(true);
    });
  });

  it('can lose another plate once its guard has passed', () => {
    limp(() => {
      const { sim, enemy } = withEnemy('warden', 3.5);
      run(sim, 2);
      sim.stomp(enemy.ball.x - 2, enemy.ball.z, 700, 1.5);
      // Long enough for the guard to pass and the floor to calm down.
      run(sim, 5);
      const left = enemy.plates;
      expect(left).toBeLessThan(WARDEN.plates);
      expect(enemy.guarded).toBe(false);

      sim.stomp(enemy.ball.x - 2, enemy.ball.z, 700, 1.5);
      run(sim, 0.6);
      expect(enemy.plates).toBe(left - 1);
    });
  });
});

describe('the Brute', () => {
  it('is bigger and heavier than a Roller and hits harder', () => {
    expect(BRUTE.radius).toBeGreaterThan(ROLLER.radius);
    expect(BRUTE.mass).toBeGreaterThan(ROLLER.mass);

    const knock = (kind: 'roller' | 'brute') => {
      const { sim } = withEnemy(kind, 6);
      let fastest = 0;
      run(sim, 6, () => {
        if (sim.player.staggered) fastest = Math.max(fastest, sim.player.ball.speed);
      });
      return fastest;
    };
    expect(knock('brute')).toBeGreaterThan(knock('roller'));
  });
});

describe('the Warden', () => {
  it('counts as a boss; ordinary enemies do not', () => {
    expect(isBoss('warden')).toBe(true);
    expect(isBoss('tyrant')).toBe(true);
    expect(isBoss('roller')).toBe(false);
    expect(isBoss('brute')).toBe(false);
  });

  it('keeps its plates while it just chases a player who never attacks', () => {
    tame(() => {
      const { sim, enemy } = withEnemy('warden', 7);
      run(sim, 20, (n) => {
        sim.input.moveX = Math.cos(n / 140);
        sim.input.moveZ = Math.sin(n / 140);
      });
      expect(enemy.plates).toBe(WARDEN.plates);
    });
  });

  it('loses plates to repeated full stomps from close by, and breaks in the end', () => {
    limp(() => {
      const { sim, enemy } = withEnemy('warden', 3);
      run(sim, 2);
      keepStomping(sim, 12);
      expect(enemy.plates).toBeLessThan(WARDEN.plates - 1);

      keepStomping(sim, 40);
      expect(sim.shattered).toBe(1);
    });
  });

  it('is not hurt by a stomp from across the arena', () => {
    limp(() => {
      const { sim, enemy } = withEnemy('warden', 9);
      run(sim, 2);
      run(sim, 2.5, (n) => (sim.input.stomp = n < 60));
      expect(enemy.plates).toBe(WARDEN.plates);
    });
  });

  it('hits the player harder than a Roller does', () => {
    const knock = (kind: 'roller' | 'warden') => {
      const { sim } = withEnemy(kind, 6.5);
      let fastest = 0;
      run(sim, 8, () => {
        if (sim.player.staggered) fastest = Math.max(fastest, sim.player.ball.speed);
      });
      return fastest;
    };
    expect(knock('warden')).toBeGreaterThan(knock('roller') * 1.1);
  });
});

describe('the Tyrant', () => {
  it('jumps a wave like a Hopper', () => {
    limp(() => {
      const { sim, enemy } = withEnemy('tyrant', 7);
      run(sim, 2.5);
      const tyrant = enemy as Hopper;
      sim.stomp(tyrant.ball.x - 3, tyrant.ball.z, 420, 1.5);

      let tookOff = false;
      let highest = 0;
      const rest = tyrant.ball.y;
      run(sim, 1.5, () => {
        tookOff ||= tyrant.airborne;
        highest = Math.max(highest, tyrant.ball.y - rest);
      });
      expect(tookOff).toBe(true);
      expect(highest).toBeGreaterThan(0.4);
      expect(tyrant.plates).toBe(TYRANT.plates);
    });
  });

  it('comes down without losing a plate or wrecking the floor', () => {
    limp(() => {
      const { sim, enemy } = withEnemy('tyrant', 7);
      run(sim, 2.5);
      sim.stomp(enemy.ball.x - 3, enemy.ball.z, 200, 1.5);
      run(sim, 5);

      expect(enemy.plates).toBe(TYRANT.plates);
      expect(enemy.ball.grounded).toBe(true);
      expect(sim.membrane.peakHeight()).toBeLessThan(2);
    });
  });

  it('can be hurt in the window after it lands', () => {
    limp(() => {
      const { sim, enemy } = withEnemy('tyrant', 7);
      run(sim, 2.5);
      const tyrant = enemy as Hopper;
      sim.stomp(tyrant.ball.x - 3, tyrant.ball.z, 420, 1.5);

      // Wait for it to land and settle, then hit the floor again while it cannot jump.
      let landed = false;
      for (let n = 0; n < 600 && !landed; n++) {
        sim.step();
        landed = n > 20 && !tyrant.airborne;
      }
      expect(landed).toBe(true);
      run(sim, HOPS.tyrant!.settle + 0.1);
      expect(tyrant.readiness).toBeLessThan(1);
      sim.stomp(tyrant.ball.x - 2, tyrant.ball.z, 900, 1.5);
      run(sim, 0.6);

      expect(tyrant.plates).toBe(TYRANT.plates - 1);
    });
  });

  it('closes on the player and rams', () => {
    const { sim, enemy } = withEnemy('tyrant', 8);
    const seen = new Set<string>();
    let closest = Infinity;
    run(sim, 8, () => {
      seen.add(enemy.state);
      closest = Math.min(closest, distance(sim, enemy));
    });
    expect(seen).toContain('windup');
    expect(seen).toContain('dash');
    expect(closest).toBeLessThan(TYRANT.ramRange);
  });
});
