import { describe, expect, it } from 'vitest';
import { THE_DRUM } from '../../src/sim/arenas';
import { SIM_DT } from '../../src/sim/constants';
import type { SimEvent } from '../../src/sim/events';
import { BREACHES, BREACH_RADIUS, ROLLER } from '../../src/sim/kinds';
import { CELL_FREE, CELL_PINNED, CELL_VOID, drumLayout, nodeCoord } from '../../src/sim/layout';
import { Membrane, createSurfaceSample } from '../../src/sim/membrane';
import type { Simulation } from '../../src/sim/simulation';
import { limp, run, unbreakable, withEnemy } from './enemyHelpers';

function drum(): Membrane {
  return new Membrane(drumLayout(THE_DRUM), SIM_DT);
}

/** Distance from the centre to the outside of the rim, going along +x. */
function rimAlongX(membrane: Membrane): number {
  const sample = createSurfaceSample();
  for (let x = 20; x > 0; x -= 0.05) {
    if (membrane.sample(x, 0, sample).cell !== CELL_VOID) return x;
  }
  throw new Error('no rim found');
}

function breaches(sim: Simulation): Extract<SimEvent, { type: 'breach' }>[] {
  return sim
    .drainEvents()
    .filter((event): event is Extract<SimEvent, { type: 'breach' }> => event.type === 'breach');
}

describe('breaching the membrane', () => {
  it('knocks out floor and rim alike', () => {
    const membrane = drum();
    const edge = rimAlongX(membrane);
    const before = Array.from(membrane.cells);
    const free = membrane.freeCount;
    const gone = membrane.breach(edge, 0, BREACH_RADIUS);

    expect(gone).toBeGreaterThan(20);
    expect(membrane.torn).toHaveLength(gone);
    const lost = membrane.torn.map((i) => before[i]);
    expect(lost).toContain(CELL_FREE);
    expect(lost).toContain(CELL_PINNED);
    expect(membrane.freeCount).toBeLessThan(free);
    for (const i of membrane.torn) expect(membrane.cells[i]).toBe(CELL_VOID);
  });

  it('leaves a hole where there was floor', () => {
    const membrane = drum();
    const edge = rimAlongX(membrane);
    const sample = createSurfaceSample();
    expect(membrane.sample(edge - 1, 0, sample).cell).toBe(CELL_FREE);

    membrane.breach(edge, 0, BREACH_RADIUS);
    expect(membrane.sample(edge - 1, 0, sample).cell).toBe(CELL_VOID);
    expect(membrane.sample(edge - 0.2, 0, sample).cell).toBe(CELL_VOID);
  });

  it('touches nothing beyond its radius', () => {
    const membrane = drum();
    const edge = rimAlongX(membrane);
    const before = Array.from(membrane.cells);
    membrane.breach(edge, 0, BREACH_RADIUS);

    membrane.cells.forEach((cell, i) => {
      if (cell === before[i]) return;
      const x = nodeCoord(membrane, i % membrane.size);
      const z = nodeCoord(membrane, Math.floor(i / membrane.size));
      expect(Math.hypot(x - edge, z)).toBeLessThanOrEqual(BREACH_RADIUS + 1e-6);
    });
  });

  it('does nothing where there is no membrane', () => {
    const membrane = drum();
    const version = membrane.layoutVersion;
    expect(membrane.breach(100, 100, BREACH_RADIUS)).toBe(0);
    expect(membrane.breach(19.5, 19.5, 0.5)).toBe(0);
    expect(membrane.layoutVersion).toBe(version);
    expect(membrane.torn).toHaveLength(0);
  });

  it('tells a view that the layout has changed', () => {
    const membrane = drum();
    const version = membrane.layoutVersion;
    membrane.breach(rimAlongX(membrane), 0, BREACH_RADIUS);
    expect(membrane.layoutVersion).toBeGreaterThan(version);
  });

  it('is mended by a reset, rim and all', () => {
    const membrane = drum();
    const before = Array.from(membrane.cells);
    const free = membrane.freeCount;
    membrane.breach(rimAlongX(membrane), 0, BREACH_RADIUS);
    membrane.reset();

    expect(Array.from(membrane.cells)).toEqual(before);
    expect(membrane.freeCount).toBe(free);
  });

  it('carries waves past the hole without blowing up', () => {
    const membrane = drum();
    const edge = rimAlongX(membrane);
    membrane.applyImpulse(edge - 4, 0, -400, 1);
    for (let n = 0; n < 30; n++) membrane.step();
    membrane.breach(edge, 0, BREACH_RADIUS);

    const start = membrane.energy().total;
    for (let n = 0; n < 600; n++) membrane.step();
    expect(Number.isFinite(membrane.peakHeight())).toBe(true);
    expect(membrane.energy().total).toBeLessThan(start);
  });
});

describe('a boss breaking the rim', () => {
  it('happens when the Warden is down to half its plates', () => {
    const { sim, enemy } = withEnemy('warden', 5);
    run(sim, 0.5);
    expect(breaches(sim)).toHaveLength(0);

    enemy.plates = BREACHES.warden![0];
    sim.step();
    const [hole] = breaches(sim);
    expect(hole).toBeDefined();
    expect(enemy.breaches).toBe(1);
    expect(sim.membrane.sample(hole.x, hole.z, createSurfaceSample()).cell).toBe(CELL_VOID);
  });

  it('opens the hole on the far side from the boss', () => {
    const { sim, enemy } = withEnemy('warden', 5);
    enemy.plates = BREACHES.warden![0];
    sim.step();
    const [hole] = breaches(sim);

    expect(hole.x).toBeLessThan(-12);
    expect(Math.abs(hole.z)).toBeLessThan(1);
    expect(Math.hypot(hole.x - enemy.ball.x, hole.z - enemy.ball.z)).toBeGreaterThan(15);
  });

  it('happens once for each mark, not on every step below it', () => {
    const { sim, enemy } = withEnemy('warden', 5);
    enemy.plates = BREACHES.warden![0];
    run(sim, 1);
    expect(breaches(sim)).toHaveLength(1);

    enemy.plates = 1;
    run(sim, 1);
    expect(breaches(sim)).toHaveLength(0);
  });

  it('is reported as a tear as well, so it can be heard', () => {
    const { sim, enemy } = withEnemy('warden', 5);
    sim.drainEvents();
    enemy.plates = BREACHES.warden![0];
    sim.step();
    expect(sim.drainEvents().map((event) => event.type)).toEqual(
      expect.arrayContaining(['breach', 'tear']),
    );
  });

  it('happens twice for the Tyrant, a quarter of the way round from each other', () => {
    const { sim, enemy } = withEnemy('tyrant', 5);
    enemy.plates = BREACHES.tyrant![0];
    sim.step();
    const [first] = breaches(sim);
    enemy.plates = BREACHES.tyrant![1];
    sim.step();
    const [second] = breaches(sim);

    expect(enemy.breaches).toBe(2);
    const turn = Math.atan2(second.z, second.x) - Math.atan2(first.z, first.x);
    expect(Math.abs(Math.cos(turn))).toBeLessThan(0.1);
  });

  it('is beyond a Brute', () => {
    const { sim, enemy } = withEnemy('brute', 5);
    enemy.plates = 1;
    run(sim, 0.5);
    expect(breaches(sim)).toHaveLength(0);
    expect(enemy.breaches).toBe(0);
  });

  it('is mended when the game is restarted', () => {
    const { sim, enemy } = withEnemy('warden', 5);
    const before = Array.from(sim.membrane.cells);
    enemy.plates = BREACHES.warden![0];
    sim.step();
    expect(Array.from(sim.membrane.cells)).not.toEqual(before);

    sim.reset();
    expect(Array.from(sim.membrane.cells)).toEqual(before);
  });

  it('gives enemies a new way off the arena', () => {
    // Rolled hard at the rim straight along -x, where the drum has no gap of its own.
    const rollOut = (holed: boolean): number =>
      limp(() =>
        unbreakable(() => {
          const { sim, enemy } = withEnemy('warden', 5);
          if (holed) enemy.plates = BREACHES.warden![0];
          const roller = sim.spawn('roller', -9, 0);
          run(sim, 2);
          roller.ball.kick(-ROLLER.mass * 9, 0, 0);
          run(sim, 5);
          return sim.ringOuts;
        }),
      );

    expect(rollOut(false)).toBe(0);
    expect(rollOut(true)).toBe(1);
  });
});
