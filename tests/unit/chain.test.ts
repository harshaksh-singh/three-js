import { describe, expect, it } from 'vitest';
import { THE_DRUM } from '../../src/sim/arenas';
import { Director, POINTS, RULES } from '../../src/sim/director';
import { drumLayout } from '../../src/sim/layout';
import type { SimEvent } from '../../src/sim/events';
import type { Round } from '../../src/sim/rounds';
import { Simulation } from '../../src/sim/simulation';
import { run } from './enemyHelpers';

// Nothing arrives for ten minutes, so the fight stays open and the arena stays empty.
const QUIET: Round[] = [
  { title: 'quiet', arrivals: [{ after: 600, kind: 'roller', count: 1, every: 1 }] },
  { title: 'after', arrivals: [{ after: 0, kind: 'roller', count: 1, every: 1 }] },
];

function fight(): { sim: Simulation; director: Director } {
  const sim = new Simulation(drumLayout(THE_DRUM));
  const director = new Director(QUIET);
  sim.director = director;
  director.start();
  run(sim, RULES.introTime + 0.1);
  sim.drainEvents();
  return { sim, director };
}

/** A light strike far from everything: enough to count as a wave, too weak to break anything. */
function wave(sim: Simulation): void {
  sim.stomp(0, 0, 5, 1);
}

function chains(sim: Simulation): number[] {
  const found = sim.drainEvents().filter((event) => event.type === 'chain');
  return found.map((event) => (event as Extract<SimEvent, { type: 'chain' }>).count);
}

describe('the chain bonus', () => {
  it('pays the usual for the first enemy a wave takes', () => {
    const { director } = fight();
    director.enemyDown('roller', false, 1);
    expect(director.score).toBe(POINTS.enemy.roller);
  });

  it('pays half as much again for each one after', () => {
    const { director } = fight();
    director.enemyDown('roller', false, 2);
    expect(director.score).toBe(POINTS.enemy.roller * 1.5);
    director.enemyDown('roller', false, 3);
    expect(director.score).toBe(POINTS.enemy.roller * 3.5);
  });

  it('stops growing at the limit', () => {
    const { director } = fight();
    director.enemyDown('roller', false, POINTS.chainLimit);
    const atLimit = director.score;
    director.enemyDown('roller', false, POINTS.chainLimit + 4);
    expect(director.score).toBe(atLimit * 2);
  });

  it('stacks with the bonus for a ring-out', () => {
    const { director } = fight();
    director.enemyDown('roller', true, 2);
    expect(director.score).toBe(POINTS.enemy.roller * POINTS.ringOutBonus * 1.5);
  });

  it('remembers the longest chain of the game', () => {
    const { director } = fight();
    director.enemyDown('roller', false, 1);
    director.enemyDown('roller', false, 2);
    director.enemyDown('roller', false, 3);
    director.enemyDown('roller', false, 1);
    expect(director.bestChain).toBe(3);

    director.start();
    expect(director.bestChain).toBe(0);
  });
});

describe('counting a chain', () => {
  it('counts everything one wave takes', () => {
    const { sim } = fight();
    const first = sim.spawn('roller', 8, 0);
    const second = sim.spawn('roller', -8, 0);
    const third = sim.spawn('roller', 0, 8);
    wave(sim);

    first.broken = true;
    second.broken = true;
    sim.step();
    expect(chains(sim)).toEqual([2]);

    third.broken = true;
    sim.step();
    expect(chains(sim)).toEqual([3]);
    expect(sim.chain).toBe(3);
  });

  it('says nothing about a wave that takes only one', () => {
    const { sim } = fight();
    sim.spawn('roller', 8, 0).broken = true;
    wave(sim);
    sim.step();
    expect(chains(sim)).toEqual([]);
    expect(sim.chain).toBe(1);
  });

  it('starts again with each new wave', () => {
    const { sim } = fight();
    const first = sim.spawn('roller', 8, 0);
    const second = sim.spawn('roller', -8, 0);
    wave(sim);
    first.broken = true;
    sim.step();

    wave(sim);
    second.broken = true;
    sim.step();
    expect(chains(sim)).toEqual([]);
    expect(sim.chain).toBe(1);
  });

  it('ends when the wave has died away', () => {
    const { sim } = fight();
    const first = sim.spawn('roller', 8, 8);
    const second = sim.spawn('roller', -8, -8);
    wave(sim);
    first.broken = true;
    sim.step();
    run(sim, 2.5);
    expect(sim.waveLive).toBe(false);

    second.broken = true;
    sim.step();
    expect(chains(sim)).toEqual([]);
  });

  it('does not chain what goes when there is no wave about', () => {
    const { sim } = fight();
    sim.spawn('roller', 8, 0).broken = true;
    sim.spawn('roller', -8, 0).broken = true;
    sim.step();
    expect(chains(sim)).toEqual([]);
    expect(sim.chain).toBe(1);
  });

  it('counts a ring-out during a wave as part of it', () => {
    const { sim } = fight();
    const first = sim.spawn('roller', 8, 0);
    const second = sim.spawn('roller', -8, 0);
    wave(sim);
    first.broken = true;
    second.ball.place(0, -20, 0);
    sim.step();
    sim.step();

    expect(sim.ringOuts).toBe(1);
    expect(chains(sim)).toEqual([2]);
  });

  it('reaches the score', () => {
    const { sim, director } = fight();
    const first = sim.spawn('roller', 8, 0);
    const second = sim.spawn('hopper', -8, 0);
    wave(sim);
    first.broken = true;
    second.broken = true;
    sim.step();

    // Taken from the end of the list first: the Hopper is the first of the chain.
    expect(director.score).toBe(POINTS.enemy.hopper + POINTS.enemy.roller * 1.5);
    expect(director.bestChain).toBe(2);
  });

  it('is forgotten by a restart', () => {
    const { sim } = fight();
    sim.spawn('roller', 8, 0).broken = true;
    sim.spawn('roller', -8, 0).broken = true;
    wave(sim);
    sim.step();
    sim.reset();
    expect(sim.chain).toBe(0);
    expect(sim.parries).toBe(0);
  });
});
