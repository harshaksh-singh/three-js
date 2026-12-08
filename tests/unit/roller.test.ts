import { describe, expect, it } from 'vitest';
import { THE_DRUM } from '../../src/sim/arenas';
import { SIM_DT } from '../../src/sim/constants';
import { drumLayout } from '../../src/sim/layout';
import { PLAYER } from '../../src/sim/player';
import { ROLLER, type Roller } from '../../src/sim/roller';
import { Simulation } from '../../src/sim/simulation';
import { RollerSpawner } from '../../src/sim/spawner';

function run(sim: Simulation, seconds: number, eachStep?: (step: number) => void): void {
  for (let n = 0; n < Math.round(seconds / SIM_DT); n++) {
    eachStep?.(n);
    sim.step();
  }
}

/** A settled arena with one Roller that has landed and can be broken. */
function withRoller(x: number, z = 0): { sim: Simulation; roller: Roller } {
  const sim = new Simulation(drumLayout(THE_DRUM));
  run(sim, 3);
  const roller = sim.spawnRoller(x, z);
  return { sim, roller };
}

/** Takes away a Roller's drive for one test, so only the floor moves it. */
function limp<T>(body: () => T): T {
  const accel = ROLLER.accel;
  ROLLER.accel = 0;
  try {
    return body();
  } finally {
    ROLLER.accel = accel;
  }
}

/** Makes Rollers impossible to shatter for one test, to look at something else. */
function unbreakable<T>(body: () => T): T {
  const load = ROLLER.breakingLoad;
  ROLLER.breakingLoad = Infinity;
  try {
    return body();
  } finally {
    ROLLER.breakingLoad = load;
  }
}

function distance(sim: Simulation, roller: Roller): number {
  return Math.hypot(roller.ball.x - sim.player.ball.x, roller.ball.z - sim.player.ball.z);
}

describe('a Roller', () => {
  it('survives being dropped onto the arena', () => {
    const { sim, roller } = withRoller(8);
    run(sim, 3);
    expect(sim.rollers).toContain(roller);
    expect(roller.broken).toBe(false);
  });

  it('heads for the player', () => {
    const { sim, roller } = withRoller(10, 3);
    run(sim, 1.5);
    const before = distance(sim, roller);
    run(sim, 2);
    expect(distance(sim, roller)).toBeLessThan(before - 4);
  });

  it('keeps chasing when the player moves away', () => {
    const { sim, roller } = withRoller(6);
    run(sim, 1.5);
    sim.input.moveZ = 1;
    run(sim, 1);
    sim.input.moveZ = 0;
    run(sim, 0.5);
    expect(roller.ball.vz).toBeGreaterThan(1);
  });

  it('bumps into the player and does not pass through', () => {
    const { sim, roller } = withRoller(5);
    let closest = Infinity;
    run(sim, 6, () => (closest = Math.min(closest, distance(sim, roller))));

    expect(closest).toBeLessThan(PLAYER.radius + ROLLER.radius + 0.05);
    expect(closest).toBeGreaterThan(PLAYER.radius + ROLLER.radius - 0.08);
  });

  it('cannot steer while it is in the air', () => {
    const { sim, roller } = withRoller(9);
    const vx = roller.ball.vx;
    run(sim, 0.3);
    // Still falling from its drop: nothing has pushed it sideways.
    expect(roller.ball.grounded).toBe(false);
    expect(roller.ball.vx).toBe(vx);
  });

  it('rolls into the dent under the player even with no drive of its own', () => {
    limp(() => {
      const { sim, roller } = withRoller(4);
      run(sim, 1.5);
      const before = distance(sim, roller);
      run(sim, 3);
      expect(distance(sim, roller)).toBeLessThan(before - 1);
    });
  });

  it('counts as a ring-out when it goes over the edge', () => {
    // No drive, so it cannot brake, and unbreakable, so only the edge can take it.
    limp(() =>
      unbreakable(() => {
        const { sim, roller } = withRoller(8);
        run(sim, 2);
        roller.ball.kick(ROLLER.mass * 14, 0, 0);
        run(sim, 5);

        expect(sim.ringOuts).toBe(1);
        expect(sim.shattered).toBe(0);
        expect(sim.rollers).toHaveLength(0);
      }),
    );
  });
});

describe('breaking a Roller with the floor', () => {
  const fullStomp = (sim: Simulation) => (n: number) => (sim.input.stomp = n < 125);
  const tap = (sim: Simulation) => (n: number) => (sim.input.stomp = n < 3);

  it('shatters one that is close to a full stomp', () => {
    limp(() => {
      const { sim } = withRoller(4);
      run(sim, 2);
      run(sim, 3, fullStomp(sim));
      expect(sim.shattered).toBe(1);
      expect(sim.rollers).toHaveLength(0);
    });
  });

  it('leaves one that is far from the same stomp standing', () => {
    limp(() => {
      const { sim, roller } = withRoller(10);
      run(sim, 2);
      run(sim, 3, fullStomp(sim));
      expect(sim.shattered).toBe(0);
      expect(roller.broken).toBe(false);
    });
  });

  it('does not break one with a light tap, even up close', () => {
    limp(() => {
      const { sim } = withRoller(4);
      run(sim, 2);
      run(sim, 3, tap(sim));
      expect(sim.shattered).toBe(0);
    });
  });

  it('hits harder the closer the Roller is', () => {
    const peak = (x: number) =>
      limp(() => {
        const { sim, roller } = withRoller(x);
        run(sim, 2);
        // Keep it alive so the whole wave can be measured.
        let highest = 0;
        run(sim, 3, (n) => {
          sim.input.stomp = n < 60;
          roller.broken = false;
          highest = Math.max(highest, roller.load);
        });
        return highest;
      });

    const near = peak(3.5);
    const mid = peak(6);
    const far = peak(10);
    expect(near).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(far);
    expect(far).toBeLessThan(ROLLER.breakingLoad);
  });

  it('breaks from the contact force alone: no force, no break', () => {
    const { sim, roller } = withRoller(4);
    run(sim, 2);
    // In the air nothing touches it, however violent the floor below.
    roller.ball.place(roller.ball.x, 6, roller.ball.z);
    sim.stomp(roller.ball.x, roller.ball.z, 5000, 1.5);
    run(sim, 0.3);
    expect(roller.load).toBeLessThan(1);
    expect(roller.broken).toBe(false);
  });
});

describe('the spawner', () => {
  it('feeds Rollers in one at a time up to its limit', () => {
    const sim = new Simulation(drumLayout(THE_DRUM));
    sim.spawner = new RollerSpawner(3, 1, 12);
    unbreakable(() => {
      run(sim, 0.9);
      expect(sim.rollers).toHaveLength(0);
      run(sim, 0.2);
      expect(sim.rollers).toHaveLength(1);
      run(sim, 6);
      expect(sim.rollers).toHaveLength(3);
    });
  });

  it('drops them at different places round the arena', () => {
    const sim = new Simulation(drumLayout(THE_DRUM));
    sim.spawner = new RollerSpawner(3, 0.1, 12);
    run(sim, 0.5);
    const [a, b, c] = sim.rollers.map((r) => Math.atan2(r.ball.z, r.ball.x));
    expect(Math.abs(a - b)).toBeGreaterThan(0.5);
    expect(Math.abs(b - c)).toBeGreaterThan(0.5);
  });

  it('starts over on reset', () => {
    const sim = new Simulation(drumLayout(THE_DRUM));
    sim.spawner = new RollerSpawner(4, 0.5, 12);
    run(sim, 3);
    expect(sim.rollers.length).toBeGreaterThan(0);

    sim.reset();

    expect(sim.rollers).toHaveLength(0);
    expect(sim.ringOuts + sim.shattered).toBe(0);
    run(sim, 0.6);
    expect(sim.rollers).toHaveLength(1);
  });
});

describe('a crowd', () => {
  it('stays stable with several Rollers and an active player', () => {
    const sim = new Simulation(drumLayout(THE_DRUM));
    sim.spawner = new RollerSpawner(6, 1.5, 12);
    run(sim, 40, (n) => {
      const beat = n % 300;
      sim.input.moveX = Math.cos(n / 170);
      sim.input.moveZ = Math.sin(n / 110);
      sim.input.jump = beat < 3;
      sim.input.stomp = beat > 120 && beat < 220;
    });

    expect(sim.membrane.peakHeight()).toBeLessThan(3);
    expect(Number.isFinite(sim.membrane.energy().total)).toBe(true);
    expect(sim.rollers.length).toBeLessThanOrEqual(6);
    // Something was fought: at least one enemy is gone one way or the other.
    expect(sim.shattered + sim.ringOuts).toBeGreaterThan(0);
    for (const roller of sim.rollers) expect(Number.isFinite(roller.ball.y)).toBe(true);
  });

  it('is repeatable', () => {
    const outcome = () => {
      const sim = new Simulation(drumLayout(THE_DRUM));
      sim.spawner = new RollerSpawner(4, 1, 12);
      run(sim, 12, (n) => {
        sim.input.moveX = n % 240 < 120 ? 1 : -1;
        sim.input.stomp = n % 200 > 100;
      });
      return {
        x: sim.player.ball.x,
        shattered: sim.shattered,
        ringOuts: sim.ringOuts,
        rollers: sim.rollers.map((r) => r.ball.x),
      };
    };
    expect(outcome()).toEqual(outcome());
  });
});
