import { describe, expect, it } from 'vitest';
import { PLAYER } from '../../src/sim/player';
import { ROLLER } from '../../src/sim/kinds';
import type { Simulation } from '../../src/sim/simulation';
import { distance, limp, run, tame, unbreakable, withEnemy } from './enemyHelpers';

describe('a Roller', () => {
  it('survives being dropped onto the arena', () => {
    const { sim, enemy } = withEnemy('roller', 8);
    run(sim, 2);
    expect(sim.enemies).toContain(enemy);
    expect(enemy.broken).toBe(false);
  });

  it('heads for the player', () => {
    const { sim, enemy } = withEnemy('roller', 10, 3);
    run(sim, 1.5);
    const before = distance(sim, enemy);
    run(sim, 1.5);
    expect(distance(sim, enemy)).toBeLessThan(before - 3);
  });

  it('keeps chasing when the player moves away', () => {
    tame(() => {
      const { sim, enemy } = withEnemy('roller', 6);
      run(sim, 1.5);
      sim.input.moveZ = 1;
      run(sim, 1);
      sim.input.moveZ = 0;
      run(sim, 0.5);
      expect(enemy.ball.vz).toBeGreaterThan(1);
    });
  });

  it('bumps into the player and does not pass through', () => {
    tame(() => {
      const { sim, enemy } = withEnemy('roller', 5);
      let closest = Infinity;
      run(sim, 6, () => (closest = Math.min(closest, distance(sim, enemy))));

      expect(closest).toBeLessThan(PLAYER.radius + ROLLER.radius + 0.05);
      expect(closest).toBeGreaterThan(PLAYER.radius + ROLLER.radius - 0.08);
    });
  });

  it('cannot steer while it is in the air', () => {
    const { sim, enemy } = withEnemy('roller', 9);
    const vx = enemy.ball.vx;
    run(sim, 0.3);
    // Still falling from its drop: nothing has pushed it sideways.
    expect(enemy.ball.grounded).toBe(false);
    expect(enemy.ball.vx).toBe(vx);
  });

  it('rolls into the dent under the player even with no drive of its own', () => {
    limp(() => {
      const { sim, enemy } = withEnemy('roller', 4);
      run(sim, 1.5);
      const before = distance(sim, enemy);
      run(sim, 3);
      expect(distance(sim, enemy)).toBeLessThan(before - 1);
    });
  });

  it('counts as a ring-out when it goes over the edge', () => {
    // No drive, so it cannot brake, and unbreakable, so only the edge can take it.
    limp(() =>
      unbreakable(() => {
        // Out on a diagonal, where the rim has a gap, and kicked straight through it.
        const { sim, enemy } = withEnemy('roller', 6, 6);
        run(sim, 2);
        enemy.ball.kick(ROLLER.mass * 10, 0, ROLLER.mass * 10);
        run(sim, 5);

        expect(sim.ringOuts).toBe(1);
        expect(sim.shattered).toBe(0);
        expect(sim.enemies).toHaveLength(0);
      }),
    );
  });
});

describe('ramming', () => {
  /** Runs until a ram has connected and the collision has played out. */
  function untilHit(sim: Simulation, limit = 8): boolean {
    for (let n = 0; n < limit * 120; n++) {
      sim.step();
      if (sim.player.staggered) {
        // The ram registers a hair before the balls touch; give them a moment to collide.
        run(sim, 0.08);
        return true;
      }
    }
    return false;
  }

  it('winds up, then launches at the player', () => {
    const { sim, enemy } = withEnemy('roller', 6);
    const seen = new Set<string>();
    let fastest = 0;
    run(sim, 6, () => {
      seen.add(enemy.state);
      fastest = Math.max(fastest, enemy.ball.speed);
    });

    expect(seen).toContain('windup');
    expect(seen).toContain('dash');
    expect(fastest).toBeGreaterThan(ROLLER.ramSpeed * 0.9);
  });

  it('does not ram before it has settled from its drop', () => {
    const { sim, enemy } = withEnemy('roller', 2);
    run(sim, 1);
    expect(enemy.state).toBe('chase');
  });

  it('knocks the player away and takes its grip for a moment', () => {
    const { sim } = withEnemy('roller', 6);
    expect(untilHit(sim)).toBe(true);

    const ball = sim.player.ball;
    const from = { x: ball.x, z: ball.z };
    expect(ball.speed).toBeGreaterThan(2.5);
    run(sim, 1.5);
    expect(Math.hypot(ball.x - from.x, ball.z - from.z)).toBeGreaterThan(1.5);
    expect(sim.player.staggered).toBe(false);
  });

  it('cannot be steered out of while staggered', () => {
    const { sim } = withEnemy('roller', 6);
    expect(untilHit(sim)).toBe(true);

    const ball = sim.player.ball;
    const heading = Math.atan2(ball.vz, ball.vx);
    // Steer hard against the knock; it should make no difference yet.
    sim.input.moveX = -Math.cos(heading);
    sim.input.moveZ = -Math.sin(heading);
    run(sim, 0.2);
    expect(sim.player.staggered).toBe(true);
    expect(ball.vx * Math.cos(heading) + ball.vz * Math.sin(heading)).toBeGreaterThan(2);
  });

  it('empties a stomp that was being charged', () => {
    const { sim } = withEnemy('roller', 6);
    sim.input.stomp = true;
    expect(untilHit(sim)).toBe(true);
    expect(sim.player.charge).toBe(0);
  });

  it('barely moves an anchored player', () => {
    unbreakable(() => {
      const { sim, enemy } = withEnemy('roller', 6);
      const ball = sim.player.ball;
      let rammed = false;
      run(sim, 5, () => {
        // Anchor only for the ram itself; holding it all the time would run out of energy.
        sim.input.anchor = enemy.state === 'windup' || enemy.state === 'dash';
        if (enemy.state === 'dash' && distance(sim, enemy) < 1.3) rammed = true;
      });

      expect(rammed).toBe(true);
      expect(sim.player.staggered).toBe(false);
      expect(Math.hypot(ball.x, ball.z)).toBeLessThan(2);
    });
  });

  it('misses a player who has moved out of the way', () => {
    const { sim, enemy } = withEnemy('roller', 6);
    let dashed = false;
    run(sim, 6, () => {
      // Sidestep as soon as it starts winding up.
      if (enemy.state === 'windup') sim.input.moveZ = 1;
      if (enemy.state === 'dash') dashed = true;
      if (enemy.state === 'recover') sim.input.moveZ = 0;
    });

    expect(dashed).toBe(true);
    expect(sim.player.staggered).toBe(false);
    expect(sim.falls).toBe(0);
  });
});

describe('breaking a Roller with the floor', () => {
  const fullStomp = (sim: Simulation) => (n: number) => (sim.input.stomp = n < 125);
  const tap = (sim: Simulation) => (n: number) => (sim.input.stomp = n < 3);

  it('shatters one that is close to a full stomp', () => {
    limp(() => {
      const { sim } = withEnemy('roller', 4);
      run(sim, 2);
      run(sim, 3, fullStomp(sim));
      expect(sim.shattered).toBe(1);
      expect(sim.enemies).toHaveLength(0);
    });
  });

  it('leaves one that is far from the same stomp standing', () => {
    limp(() => {
      const { sim, enemy } = withEnemy('roller', 10);
      run(sim, 2);
      run(sim, 3, fullStomp(sim));
      expect(sim.shattered).toBe(0);
      expect(enemy.broken).toBe(false);
    });
  });

  it('does not break one with a light tap, even up close', () => {
    limp(() => {
      const { sim } = withEnemy('roller', 4);
      run(sim, 2);
      run(sim, 3, tap(sim));
      expect(sim.shattered).toBe(0);
    });
  });

  it('hits harder the closer the Roller is', () => {
    const peak = (x: number) =>
      limp(() => {
        const { sim, enemy } = withEnemy('roller', x);
        run(sim, 2);
        // Keep it alive so the whole wave can be measured.
        let highest = 0;
        run(sim, 3, (n) => {
          sim.input.stomp = n < 60;
          enemy.broken = false;
          highest = Math.max(highest, enemy.load);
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
    const { sim, enemy } = withEnemy('roller', 4);
    run(sim, 2);
    // In the air nothing touches it, however violent the floor below.
    enemy.ball.place(enemy.ball.x, 6, enemy.ball.z);
    sim.stomp(enemy.ball.x, enemy.ball.z, 5000, 1.5);
    run(sim, 0.3);
    expect(enemy.load).toBeLessThan(1);
    expect(enemy.broken).toBe(false);
  });

  it('does not break itself by ramming, even with a wave on the floor', () => {
    const { sim, enemy } = withEnemy('roller', 6);
    let checked = false;
    run(sim, 5, (n) => {
      if (enemy.state === 'windup') sim.input.moveZ = 1;
      // Keep a shockwave live the whole time, so only its bracing protects it.
      if (n % 100 === 0) sim.stomp(-9, -9, 5, 0.5);
      if (enemy.state === 'recover' && !checked) {
        checked = true;
        expect(sim.shattered).toBe(0);
      }
    });
    expect(checked).toBe(true);
  });
});

describe('things that do not break a Roller', () => {
  it('crashing into the rim after a missed ram', () => {
    const { sim, enemy } = withEnemy('roller', 6);
    let dashed = false;
    run(sim, 5, () => {
      if (enemy.state === 'windup') sim.input.moveZ = 1;
      if (enemy.state === 'dash') dashed = true;
    });
    expect(dashed).toBe(true);
    expect(sim.shattered).toBe(0);
  });

  it('being thrown into the air and landing hard', () => {
    limp(() => {
      const { sim, enemy } = withEnemy('roller', 6);
      run(sim, 2);
      enemy.ball.kick(0, ROLLER.mass * 6.5, 0);
      let highest = 0;
      let hardest = 0;
      run(sim, 3, () => {
        highest = Math.max(highest, enemy.ball.y);
        hardest = Math.max(hardest, enemy.load);
      });

      // The landing is far beyond its limit, and still does not count.
      expect(highest).toBeGreaterThan(1.5);
      expect(hardest).toBeGreaterThan(ROLLER.breakingLoad);
      expect(enemy.broken).toBe(false);
    });
  });

  it('the player rolling past with no stomp', () => {
    tame(() => {
      const { sim } = withEnemy('roller', 5);
      run(sim, 12, (n) => {
        sim.input.moveX = Math.cos(n / 90);
        sim.input.moveZ = Math.sin(n / 90);
      });
      expect(sim.shattered).toBe(0);
    });
  });

  it('the player jumping right next to it', () => {
    tame(() => {
      const { sim, enemy } = withEnemy('roller', 2);
      run(sim, 2.5);
      // Jump after jump, with the Roller pressed up against the ball.
      run(sim, 8, (n) => (sim.input.jump = n % 160 < 3));

      expect(sim.shattered).toBe(0);
      expect(sim.enemies).toContain(enemy);
    });
  });

  it('but a dive onto the same spot does break it', () => {
    tame(() => {
      const { sim } = withEnemy('roller', 2);
      run(sim, 2.5);
      run(sim, 4, (n) => {
        sim.input.jump = n < 3;
        sim.input.stomp = n > 50 && n < 54;
      });
      expect(sim.shattered).toBe(1);
    });
  });

  it('a stomp that died away before it arrived', () => {
    limp(() => {
      const { sim, enemy } = withEnemy('roller', 4);
      run(sim, 2);
      // A feeble stomp far away: it makes a shockwave "live" without hurting anything.
      sim.stomp(-9, -9, 5, 0.5);
      expect(sim.waveLive).toBe(true);
      run(sim, 3);
      expect(sim.waveLive).toBe(false);

      // Now the floor hits it hard with no shockwave of the player's live.
      enemy.ball.kick(0, ROLLER.mass * 5, 0);
      run(sim, 2);
      expect(enemy.broken).toBe(false);
    });
  });
});
