import { describe, expect, it } from 'vitest';
import { HOP, type Hopper } from '../../src/sim/hopper';
import { HOPPER, ROLLER } from '../../src/sim/kinds';
import { OPEN_FLOOR, limp, run, withEnemy } from './enemyHelpers';

/** A Hopper that has landed and is ready, with the player well away from it. */
function settledHopper(x = 9) {
  const { sim, enemy } = withEnemy('hopper', x, 0, OPEN_FLOOR);
  run(sim, 2.5);
  return { sim, hopper: enemy as Hopper };
}

/** A sharp hit on the floor a few metres from the Hopper, on the player's side. */
function strike(sim: ReturnType<typeof settledHopper>['sim'], hopper: Hopper): void {
  sim.stomp(hopper.ball.x - 3, hopper.ball.z, 420, 1.5);
}

describe('a Hopper', () => {
  it('stays on the floor while the floor is calm', () => {
    limp(() => {
      const { sim, hopper } = settledHopper();
      let hops = 0;
      run(sim, 3, () => (hops += hopper.airborne ? 1 : 0));
      expect(hops).toBe(0);
    });
  });

  it('hops when a wave reaches it', () => {
    limp(() => {
      const { sim, hopper } = settledHopper();
      strike(sim, hopper);

      let highest = 0;
      let tookOff = false;
      const rest = hopper.ball.y;
      run(sim, 1.2, () => {
        tookOff ||= hopper.airborne;
        highest = Math.max(highest, hopper.ball.y - rest);
      });

      expect(tookOff).toBe(true);
      expect(highest).toBeGreaterThan(0.6);
    });
  });

  it('lets a single wave pass underneath without breaking', () => {
    limp(() => {
      const { sim, hopper } = settledHopper();
      strike(sim, hopper);
      run(sim, 4);
      expect(hopper.broken).toBe(false);
      expect(sim.shattered).toBe(0);
    });
  });

  it('would have broken from that same wave had it stayed down', () => {
    limp(() => {
      const trigger = HOP.trigger;
      HOP.trigger = Infinity;
      try {
        const { sim, hopper } = settledHopper();
        strike(sim, hopper);
        run(sim, 2);
        expect(sim.shattered).toBe(1);
      } finally {
        HOP.trigger = trigger;
      }
    });
  });

  it('does not break from its own landing', () => {
    limp(() => {
      const { sim, hopper } = settledHopper();
      // A wave just big enough to set it off, nowhere near big enough to hurt.
      sim.stomp(hopper.ball.x - 2.5, hopper.ball.z, 150, 1.2);
      let tookOff = false;
      run(sim, 3, () => (tookOff ||= hopper.airborne));

      expect(tookOff).toBe(true);
      expect(hopper.broken).toBe(false);
      expect(hopper.ball.grounded).toBe(true);
    });
  });

  it('cannot hop again straight after landing', () => {
    limp(() => {
      const { sim, hopper } = settledHopper();
      strike(sim, hopper);
      let landed = false;
      run(sim, 3, () => {
        if (!landed && !hopper.airborne && hopper.readiness < 1) landed = true;
      });
      expect(landed).toBe(true);

      const again = settledHopper();
      strike(again.sim, again.hopper);
      let hops = 0;
      let wasAirborne = false;
      run(again.sim, 1.8, () => {
        if (again.hopper.airborne && !wasAirborne) hops++;
        wasAirborne = again.hopper.airborne;
      });
      // Its own landing shakes the floor, but that is not allowed to set off another hop.
      expect(hops).toBe(1);
    });
  });

  it('is broken by a second wave that arrives while it recovers', () => {
    limp(() => {
      const { sim, hopper } = settledHopper();
      strike(sim, hopper);

      // Find when it comes down, then replay with a second hit timed to land
      // in the middle of its recovery.
      let landedAt = -1;
      run(sim, 2, (n) => {
        if (landedAt < 0 && n > 20 && !hopper.airborne) landedAt = n;
      });
      expect(landedAt).toBeGreaterThan(0);
      expect(hopper.broken).toBe(false);

      const second = settledHopper();
      strike(second.sim, second.hopper);
      run(second.sim, (landedAt + 40) / 120);
      strike(second.sim, second.hopper);
      run(second.sim, 1.2);

      expect(second.sim.shattered).toBe(1);
    });
  });

  it('simply hops again if the second wave comes too late', () => {
    limp(() => {
      const { sim, hopper } = settledHopper();
      strike(sim, hopper);
      run(sim, 1 + HOP.cooldown + 0.6);
      strike(sim, hopper);

      let tookOff = false;
      run(sim, 1, () => (tookOff ||= hopper.airborne));
      expect(tookOff).toBe(true);
      expect(sim.shattered).toBe(0);
    });
  });

  it('can be caught by its own wave coming back off the rim', () => {
    limp(() => {
      // On the real arena the rim is close: the wave it hopped over returns
      // while it is still recovering.
      const { sim, enemy } = withEnemy('hopper', 8);
      run(sim, 2.5);
      sim.stomp(enemy.ball.x - 3, enemy.ball.z, 420, 1.5);
      run(sim, 4);
      expect(sim.shattered).toBe(1);
    });
  });

  it('is lighter and slower than a Roller', () => {
    expect(HOPPER.mass).toBeLessThan(ROLLER.mass);
    expect(HOPPER.speed).toBeLessThan(ROLLER.speed);
  });
});
