import { describe, expect, it } from 'vitest';
import { THE_DRUM } from '../../src/sim/arenas';
import { Director, POINTS, RULES } from '../../src/sim/director';
import { hardened } from '../../src/sim/enemy';
import { HOPPER, MITE, SPLITS, SPLITTER } from '../../src/sim/kinds';
import { drumLayout } from '../../src/sim/layout';
import { ROUNDS } from '../../src/sim/rounds';
import { Simulation } from '../../src/sim/simulation';
import { limp, run, withEnemy } from './enemyHelpers';

function stomp(sim: Simulation, seconds: number): void {
  sim.input.stomp = true;
  run(sim, seconds);
  sim.input.stomp = false;
}

describe('a Splitter', () => {
  it('breaks into three Mites', () => {
    const { sim, enemy } = withEnemy('splitter', 6);
    run(sim, 2);
    enemy.broken = true;
    sim.step();

    expect(sim.shattered).toBe(1);
    expect(sim.enemies.map((piece) => piece.kind)).toEqual(['mite', 'mite', 'mite']);
  });

  it('scatters them around the place it broke', () => {
    limp(() => {
      const { sim, enemy } = withEnemy('splitter', 6);
      run(sim, 2);
      const { x, z } = enemy.ball;
      enemy.broken = true;
      sim.step();
      for (const mite of sim.enemies) {
        expect(Math.hypot(mite.ball.x - x, mite.ball.z - z)).toBeLessThan(0.7);
      }

      run(sim, 1);
      const [a, b, c] = sim.enemies.map((mite) => mite.ball);
      for (const [one, other] of [
        [a, b],
        [b, c],
        [c, a],
      ]) {
        expect(Math.hypot(one.x - other.x, one.z - other.z)).toBeGreaterThan(2);
      }
    });
  });

  it('reports each Mite dropping in', () => {
    const { sim, enemy } = withEnemy('splitter', 6);
    run(sim, 2);
    sim.drainEvents();
    enemy.broken = true;
    sim.step();

    const events = sim.drainEvents();
    expect(events.filter((event) => event.type === 'shatter')).toHaveLength(1);
    expect(events.filter((event) => event.type === 'spawn')).toHaveLength(3);
  });

  it('leaves nothing behind when it is knocked off the arena', () => {
    const { sim, enemy } = withEnemy('splitter', 6);
    enemy.ball.place(40, 0, 0);
    run(sim, 4);

    expect(sim.ringOuts).toBe(1);
    expect(sim.enemies).toHaveLength(0);
  });

  it('gives its pieces the hardening it had itself', () => {
    const sim = new Simulation(drumLayout(THE_DRUM));
    const splitter = sim.spawn('splitter', 6, 0, 0.8);
    splitter.broken = true;
    sim.step();

    for (const mite of sim.enemies) {
      expect(mite.threat).toBe(0.8);
      expect(mite.tuning.speed).toBeCloseTo(hardened(MITE, 0.8).speed, 10);
    }
  });

  it('is broken by a full stomp from three metres, and its Mites outlive that wave', () => {
    limp(() => {
      const { sim } = withEnemy('splitter', 3);
      run(sim, 2);
      stomp(sim, 1);
      run(sim, 1.2);

      expect(sim.shattered).toBe(1);
      expect(sim.enemies).toHaveLength(3);
    });
  });

  it('shrugs off a tap', () => {
    limp(() => {
      const { sim, enemy } = withEnemy('splitter', 3);
      run(sim, 2);
      stomp(sim, 0.02);
      run(sim, 2.2);
      expect(sim.enemies).toEqual([enemy]);
    });
  });
});

describe('a Mite', () => {
  it('is the smallest and lightest thing on the arena', () => {
    expect(MITE.radius).toBeLessThan(HOPPER.radius);
    expect(MITE.mass).toBeLessThan(HOPPER.mass);
    expect(MITE.stagger).toBeLessThan(HOPPER.stagger);
    expect(SPLITS.splitter).toEqual({ into: 'mite', count: 3 });
    expect(SPLITS.mite).toBeUndefined();
  });

  it('survives being dropped in', () => {
    const { sim, enemy } = withEnemy('mite', 7);
    run(sim, 2);
    expect(sim.enemies).toEqual([enemy]);
  });

  it('breaks from a half stomp close by, once it has gathered itself', () => {
    limp(() => {
      const { sim } = withEnemy('mite', 2);
      run(sim, 2);
      stomp(sim, 0.5);
      run(sim, 2.2);
      expect(sim.shattered).toBe(1);
    });
  });

  it('does not break from a tap across the arena', () => {
    limp(() => {
      const { sim, enemy } = withEnemy('mite', 6);
      run(sim, 2);
      stomp(sim, 0.02);
      run(sim, 2.2);
      expect(sim.enemies).toEqual([enemy]);
    });
  });

  it('chases the player and rams', () => {
    const { sim, enemy } = withEnemy('mite', 8);
    let rammed = false;
    run(sim, 6, () => (rammed ||= enemy.state === 'dash'));
    expect(rammed).toBe(true);
  });

  it('leaves nothing behind when it breaks', () => {
    const { sim, enemy } = withEnemy('mite', 6);
    enemy.broken = true;
    sim.step();
    expect(sim.enemies).toHaveLength(0);
  });
});

describe('Splitters in a game', () => {
  function game(): { sim: Simulation; director: Director } {
    const sim = new Simulation(drumLayout(THE_DRUM));
    const director = new Director([
      { title: 'one', arrivals: [{ after: 0, kind: 'splitter', count: 1, every: 1 }] },
    ]);
    sim.director = director;
    director.start();
    run(sim, RULES.introTime + 0.1);
    return { sim, director };
  }

  it('keeps the round going until the Mites have gone too', () => {
    const { sim, director } = game();
    sim.enemies[0].broken = true;
    sim.step();
    sim.step();
    expect(director.phase).toBe('fight');
    expect(sim.enemies).toHaveLength(3);

    for (const mite of sim.enemies) mite.broken = true;
    sim.step();
    sim.step();
    expect(director.phase).toBe('won');
  });

  it('scores the Splitter and then each Mite', () => {
    const { sim, director } = game();
    sim.enemies[0].broken = true;
    sim.step();
    expect(director.score).toBe(POINTS.enemy.splitter);

    sim.enemies[0].broken = true;
    sim.step();
    expect(director.score).toBe(POINTS.enemy.splitter + POINTS.enemy.mite);
  });

  it('first turns up in round eleven, on its own with Rollers', () => {
    const first = ROUNDS.findIndex((round) => round.arrivals.some((a) => a.kind === 'splitter'));
    expect(first).toBe(10);
    const kinds = new Set(ROUNDS[10].arrivals.map((arrival) => arrival.kind));
    expect([...kinds].sort()).toEqual(['roller', 'splitter']);
  });

  it('never sends Mites in on their own', () => {
    for (const round of ROUNDS) {
      expect(round.arrivals.some((arrival) => arrival.kind === 'mite')).toBe(false);
    }
  });

  it('is slower and heavier than the Mites it carries', () => {
    expect(SPLITTER.mass).toBeGreaterThan(MITE.mass * 3);
    expect(SPLITTER.speed).toBeLessThan(MITE.speed);
  });
});
