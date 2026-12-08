import { describe, expect, it } from 'vitest';
import { THE_DRUM } from '../../src/sim/arenas';
import { EVENT_LIMIT, type SimEvent, type SimEventType } from '../../src/sim/events';
import { drumLayout } from '../../src/sim/layout';
import { Simulation } from '../../src/sim/simulation';
import { OPEN_FLOOR, limp, run, withEnemy } from './enemyHelpers';

/** Runs for a while, collecting every event reported along the way. */
function collect(sim: Simulation, seconds: number, eachStep?: (step: number) => void): SimEvent[] {
  const events: SimEvent[] = [];
  run(sim, seconds, (n) => {
    eachStep?.(n);
    events.push(...sim.drainEvents());
  });
  events.push(...sim.drainEvents());
  return events;
}

function types(events: SimEvent[]): SimEventType[] {
  return events.map((event) => event.type);
}

function settled(): Simulation {
  const sim = new Simulation(drumLayout(THE_DRUM));
  run(sim, 2);
  sim.drainEvents();
  return sim;
}

describe('what the simulation reports about the player', () => {
  it('reports nothing while nothing happens', () => {
    const sim = settled();
    expect(collect(sim, 2)).toEqual([]);
  });

  it('reports a stomp with how hard it was', () => {
    const sim = settled();
    const events = collect(sim, 1.5, (n) => (sim.input.stomp = n < 60));
    const slam = events.find((event) => event.type === 'slam');
    expect(slam).toBeDefined();
    expect(slam).toMatchObject({ type: 'slam' });
    if (slam?.type === 'slam') expect(slam.strength).toBeCloseTo(0.5, 1);
    expect(types(events).filter((type) => type === 'slam')).toHaveLength(1);
  });

  it('reports a jump and then the landing', () => {
    const sim = settled();
    const events = types(collect(sim, 2.5, (n) => (sim.input.jump = n < 3)));
    expect(events).toContain('jump');
    expect(events).toContain('land');
    expect(events.indexOf('jump')).toBeLessThan(events.indexOf('land'));
  });

  it('reports a harder landing after a dive', () => {
    const landing = (dive: boolean) => {
      const sim = settled();
      const events = collect(sim, 2.5, (n) => {
        sim.input.jump = n < 3;
        sim.input.stomp = dive && n > 50 && n < 54;
      });
      const land = events.find((event) => event.type === 'land');
      return land?.type === 'land' ? land.strength : 0;
    };
    expect(landing(true)).toBeGreaterThan(landing(false));
    expect(landing(true)).toBeLessThanOrEqual(1);
  });

  it('reports a dive only when one happens', () => {
    const sim = settled();
    const events = types(
      collect(sim, 2, (n) => {
        sim.input.jump = n < 3;
        sim.input.stomp = n > 50 && n < 54;
      }),
    );
    expect(events.filter((type) => type === 'dive')).toHaveLength(1);
  });

  it('reports the anchor going on and coming off', () => {
    const sim = settled();
    const events = collect(sim, 1, (n) => (sim.input.anchor = n > 10 && n < 60)).filter(
      (event) => event.type === 'anchor',
    );
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ on: true });
    expect(events[1]).toMatchObject({ on: false });
  });

  it('reports falling off the arena', () => {
    const sim = settled();
    sim.player.ball.place(40, 0, 0);
    const events = types(collect(sim, 4));
    expect(events.filter((type) => type === 'fall')).toHaveLength(1);
  });

  it('says where things happened', () => {
    const sim = settled();
    sim.input.moveX = 1;
    run(sim, 1);
    sim.input.moveX = 0;
    sim.drainEvents();
    const events = collect(sim, 1, (n) => (sim.input.jump = n < 3));
    const jump = events.find((event) => event.type === 'jump')!;
    expect(jump.x).toBeGreaterThan(2);
    expect(Math.abs(jump.z)).toBeLessThan(0.5);
  });
});

describe('what the simulation reports about enemies', () => {
  it('reports each enemy dropping in, and what kind it is', () => {
    const sim = settled();
    sim.spawn('brute', 5, 0);
    sim.spawn('hopper', -5, 0);
    const events = sim.drainEvents();
    expect(events).toEqual([
      { type: 'spawn', x: 5, z: 0, kind: 'brute' },
      { type: 'spawn', x: -5, z: 0, kind: 'hopper' },
    ]);
  });

  it('reports the wind-up before a ram, then the ram, then the hit', () => {
    const { sim } = withEnemy('roller', 6);
    const events = types(collect(sim, 6)).filter((type) =>
      ['windup', 'dash', 'hit'].includes(type),
    );
    expect(events.slice(0, 3)).toEqual(['windup', 'dash', 'hit']);
  });

  it('reports an enemy breaking, once', () => {
    limp(() => {
      const { sim } = withEnemy('roller', 3.5);
      run(sim, 2);
      sim.drainEvents();
      const events = collect(sim, 3, (n) => (sim.input.stomp = n < 125));
      const shatters = events.filter((event) => event.type === 'shatter');
      expect(shatters).toHaveLength(1);
      expect(shatters[0]).toMatchObject({ kind: 'roller' });
    });
  });

  it('reports a plate going as a crack, and only the last one as breaking', () => {
    limp(() => {
      const { sim, enemy } = withEnemy('brute', 3.5);
      run(sim, 2);
      sim.drainEvents();
      const events: SimEvent[] = [];
      // Stomp until it is gone.
      for (let n = 0; n < 120 * 30 && sim.enemies.includes(enemy); n++) {
        const ready = sim.player.energy >= 0.75 || sim.player.charge > 0;
        sim.input.stomp = ready && sim.player.charge < 1;
        sim.step();
        events.push(...sim.drainEvents());
      }
      const marks = types(events).filter((type) => type === 'crack' || type === 'shatter');
      expect(marks).toEqual(['crack', 'shatter']);
    });
  });

  it('reports a Hopper hopping', () => {
    limp(() => {
      const { sim, enemy } = withEnemy('hopper', 9, 0, OPEN_FLOOR);
      run(sim, 2.5);
      sim.drainEvents();
      sim.stomp(enemy.ball.x - 3, enemy.ball.z, 420, 1.5);
      const hops = collect(sim, 1).filter((event) => event.type === 'hop');
      expect(hops).toHaveLength(1);
      expect(hops[0]).toMatchObject({ kind: 'hopper' });
    });
  });

  it('reports an enemy going over the edge as a ring-out, not as breaking', () => {
    limp(() => {
      const { sim, enemy } = withEnemy('roller', 6, 6);
      run(sim, 2);
      sim.drainEvents();
      enemy.ball.kick(enemy.ball.mass * 10, 0, enemy.ball.mass * 10);
      const events = types(collect(sim, 5));
      expect(events).toContain('ringout');
      expect(events).not.toContain('shatter');
    });
  });
});

describe('the event queue', () => {
  it('hands each event over once', () => {
    const sim = settled();
    sim.spawn('roller', 5, 0);
    expect(sim.drainEvents()).toHaveLength(1);
    expect(sim.drainEvents()).toHaveLength(0);
  });

  it('does not grow without limit when nobody collects', () => {
    const sim = settled();
    for (let n = 0; n < EVENT_LIMIT + 50; n++) sim.stomp(0, 0, 1, 1);
    for (let n = 0; n < EVENT_LIMIT + 50; n++) {
      const enemy = sim.spawn('roller', 5, 0);
      enemy.broken = true;
      sim.step();
    }
    expect(sim.drainEvents().length).toBeLessThanOrEqual(EVENT_LIMIT);
  });

  it('is emptied by a reset', () => {
    const sim = settled();
    sim.spawn('roller', 5, 0);
    sim.reset();
    expect(sim.drainEvents()).toEqual([]);
  });
});
