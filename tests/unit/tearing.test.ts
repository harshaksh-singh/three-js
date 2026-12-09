import { describe, expect, it } from 'vitest';
import { MembraneView } from '../../src/render/membraneView';
import type { SimEvent } from '../../src/sim/events';
import { CELL_FREE, CELL_VOID, drumLayout, type DrumOptions } from '../../src/sim/layout';
import { GEL, GLASS, MATERIALS, RUBBER } from '../../src/sim/materials';
import { Membrane, createSurfaceSample } from '../../src/sim/membrane';
import { Simulation } from '../../src/sim/simulation';
import { DT } from './helpers';

const DRUM: DrumOptions = { size: 96, spacing: 0.32, radius: 12, rimWidth: 0.9 };
/** The two nodes either side of the middle of the grid, which has no node of its own. */
const MIDDLE = [47 * 96 + 47, 48 * 96 + 48];
/** Steps for the waves of the ball's own arrival to die down. */
const SETTLE = 360;
/** Steps to hold the stomp key for a full charge, with a few to spare. */
const FULL_CHARGE = 125;

function floorOf(material: number): Membrane {
  return new Membrane(drumLayout({ ...DRUM, floor: material }), DT);
}

/** A blow no ball could deliver: 1200 N*s over a disc 1.5 m in radius. */
function strike(membrane: Membrane, x = 0, z = 0): void {
  membrane.applyImpulse(x, z, -1200, 1.5);
}

/** Steps a bare membrane and returns every node that tore, in the order it went. */
function tornOver(membrane: Membrane, steps: number): number[] {
  const torn: number[] = [];
  for (let n = 0; n < steps; n++) {
    membrane.step();
    torn.push(...membrane.torn);
  }
  return torn;
}

/** Steps until something tears and returns what did. */
function firstTear(membrane: Membrane): number[] {
  for (let n = 0; n < 120; n++) {
    membrane.step();
    if (membrane.torn.length > 0) return membrane.torn.slice();
  }
  throw new Error('nothing tore');
}

function glassDrum(): Simulation {
  return new Simulation(drumLayout({ ...DRUM, floor: GLASS }));
}

/** Steps a simulation and returns how many nodes tore along the way. */
function advance(sim: Simulation, steps: number, eachStep?: (step: number) => void): number {
  let torn = 0;
  for (let n = 0; n < steps; n++) {
    eachStep?.(n);
    sim.step();
    torn += sim.membrane.torn.length;
  }
  return torn;
}

function tears(events: SimEvent[]): SimEvent[] {
  return events.filter((event) => event.type === 'tear');
}

describe('a floor that tears', () => {
  it('tears glass under a strike that rubber takes', () => {
    const glass = floorOf(GLASS);
    const rubber = floorOf(RUBBER);
    const whole = rubber.freeCount;
    strike(glass);
    strike(rubber);

    const lost = tornOver(glass, 240);

    expect(lost.length).toBeGreaterThan(0);
    expect(glass.freeCount).toBe(whole - lost.length);
    expect(tornOver(rubber, 240)).toEqual([]);
    expect(rubber.freeCount).toBe(whole);
  });

  it('leaves weaker strikes on glass with nothing to show for them', () => {
    const glass = floorOf(GLASS);
    glass.applyImpulse(0, 0, -300, 1.5);
    expect(tornOver(glass, 240)).toEqual([]);
  });

  it('turns torn nodes into empty space, flat and still, and keeps them that way', () => {
    const glass = floorOf(GLASS);
    strike(glass);
    const lost = firstTear(glass);

    const gone = () => {
      for (const i of lost) {
        expect(glass.cells[i]).toBe(CELL_VOID);
        expect(glass.height[i]).toBe(0);
        expect(glass.velocity[i]).toBe(0);
      }
    };
    gone();

    // More blows next to the hole, and time, bring nothing back.
    for (let n = 0; n < 600; n++) {
      if (n % 150 === 0) glass.applyImpulse(1, 0, -200, 1.5);
      glass.step();
    }
    gone();
  });

  it('lists what tore for the step it tore in and no longer', () => {
    const glass = floorOf(GLASS);
    expect(glass.torn).toEqual([]);
    strike(glass);

    const lost = firstTear(glass);
    expect(new Set(lost).size).toBe(lost.length);

    glass.step();
    expect(glass.torn).toEqual([]);
  });

  it('takes a piece with it once nothing joins that piece to the rest of the floor', () => {
    const glass = floorOf(GLASS);
    // Wide enough that the floor gives way in a ring, well clear of the middle.
    glass.applyImpulse(0, 0, -4000, 2.5);

    const lost = tornOver(glass, 60);

    for (const i of MIDDLE) expect(lost).toContain(i);
    expect(glass.sample(0, 0, createSurfaceSample()).cell).toBe(CELL_VOID);
  });

  it('counts a new layout once for a step that tears, and not at all for one that does not', () => {
    const glass = floorOf(GLASS);
    const built = glass.layoutVersion;
    glass.step();
    expect(glass.layoutVersion).toBe(built);

    strike(glass);
    firstTear(glass);
    expect(glass.layoutVersion).toBe(built + 1);

    glass.refresh();
    expect(glass.layoutVersion).toBe(built + 2);
  });

  it('stays sound afterwards', () => {
    const glass = floorOf(GLASS);
    glass.applyImpulse(0, 0, -4000, 4);
    strike(glass, 6, 2);
    tornOver(glass, 60);

    let peak = 0;
    for (let n = 0; n < 2000; n++) {
      if (n === 500) strike(glass, -5, -5);
      glass.step();
      peak = Math.max(peak, glass.peakHeight());
    }

    expect(glass.freeCount).toBeGreaterThan(0);
    expect(peak).toBeLessThan(3);
    expect(glass.peakHeight()).toBeLessThan(0.2);
    expect(Number.isFinite(glass.energy().total)).toBe(true);
    expect(Number.isFinite(glass.momentum())).toBe(true);
    expect(glass.height.every(Number.isFinite)).toBe(true);
    expect(glass.velocity.every(Number.isFinite)).toBe(true);
  });

  it('tears the same nodes when the same strike is repeated', () => {
    const blow = (glass: Membrane) => {
      strike(glass, 1.1, -2.3);
      return tornOver(glass, 240);
    };
    const first = blow(floorOf(GLASS));
    expect(first.length).toBeGreaterThan(0);
    expect(blow(floorOf(GLASS))).toEqual(first);
  });

  it('is whole again after a reset, and then tears just as it did before', () => {
    const glass = floorOf(GLASS);
    const whole = glass.freeCount;
    strike(glass);
    const first = tornOver(glass, 240);
    const built = glass.layoutVersion;

    glass.reset();

    expect(glass.freeCount).toBe(whole);
    for (const i of first) expect(glass.cells[i]).toBe(CELL_FREE);
    expect(glass.layoutVersion).toBe(built + 1);
    expect(glass.torn).toEqual([]);

    strike(glass);
    expect(tornOver(glass, 240)).toEqual(first);
  });
});

describe('how much glass takes from the player', () => {
  it('has a limit to tear at', () => {
    expect(MATERIALS[GLASS].tearsAt).toBeGreaterThan(0);
    expect(MATERIALS[RUBBER].tearsAt).toBeUndefined();
  });

  it('carries the ball at rest and rolling around for five seconds', () => {
    const sim = glassDrum();
    const whole = sim.membrane.freeCount;

    const atRest = advance(sim, SETTLE);
    const rolling = advance(sim, 600, (n) => {
      // A circle for half the time, then sharp turns back and forth.
      sim.input.moveX = n < 300 ? Math.cos(n / 60) : Math.floor(n / 60) % 2 ? 1 : -1;
      sim.input.moveZ = n < 300 ? Math.sin(n / 60) : 0;
    });

    expect(atRest).toBe(0);
    expect(rolling).toBe(0);
    expect(sim.membrane.freeCount).toBe(whole);
    expect(sim.player.ball.grounded).toBe(true);
    expect(sim.falls).toBe(0);
  });

  it('carries a plain jump and its landing', () => {
    const sim = glassDrum();
    advance(sim, SETTLE);

    let highest = 0;
    let landed = false;
    // Long enough for the landing and for the bounces that follow it.
    const torn = advance(sim, 720, (n) => {
      sim.input.jump = n < 3;
      const ball = sim.player.ball;
      highest = Math.max(highest, ball.y);
      if (highest > 1.5 && ball.grounded) landed = true;
    });

    expect(highest).toBeGreaterThan(1.5);
    expect(landed).toBe(true);
    expect(torn).toBe(0);
  });

  it('gives way under a fully charged stomp', () => {
    const sim = glassDrum();
    advance(sim, SETTLE);

    const torn = advance(sim, FULL_CHARGE + 120, (n) => (sim.input.stomp = n < FULL_CHARGE));

    expect(torn).toBeGreaterThanOrEqual(1);
  });
});

describe('what a tear does to the game', () => {
  it('reports one tear for each step in which something tore', () => {
    const sim = glassDrum();
    advance(sim, SETTLE);
    sim.drainEvents();
    // Wide enough that the floor goes in several stages, a few steps apart.
    sim.stomp(5, 0, 4000, 4);

    let stepsWithTears = 0;
    const reported: SimEvent[] = [];
    for (let n = 0; n < 120; n++) {
      sim.step();
      const now = tears(sim.drainEvents());
      const tore = sim.membrane.torn.length > 0;
      expect(now).toHaveLength(tore ? 1 : 0);
      if (tore) stepsWithTears++;
      reported.push(...now);
    }

    expect(stepsWithTears).toBeGreaterThan(1);
    expect(reported).toHaveLength(stepsWithTears);
  });

  it('places the tear in the middle of what was lost', () => {
    const sim = glassDrum();
    advance(sim, SETTLE);
    sim.drainEvents();
    sim.stomp(5, -3, 1200, 1.5);

    advance(sim, 60);

    const [tear] = tears(sim.drainEvents());
    expect(tear.x).toBeCloseTo(5, 0);
    expect(tear.z).toBeCloseTo(-3, 0);
  });

  it('reports a tear when the player stomps through the floor', () => {
    const sim = glassDrum();
    advance(sim, SETTLE);
    sim.drainEvents();

    advance(sim, FULL_CHARGE + 120, (n) => (sim.input.stomp = n < FULL_CHARGE));

    const events = sim.drainEvents();
    expect(tears(events)).toHaveLength(1);
    expect(events.findIndex((event) => event.type === 'slam')).toBeLessThan(
      events.findIndex((event) => event.type === 'tear'),
    );
  });

  it('drops a ball whose patch of glass tears away under it', () => {
    const sim = new Simulation(
      drumLayout({ ...DRUM, gelPatches: [{ x: 0, z: 0, radius: 2.5, material: GLASS }] }),
    );
    const sample = createSurfaceSample();
    advance(sim, SETTLE);
    expect(sim.player.ball.grounded).toBe(true);
    expect(sim.falls).toBe(0);

    sim.stomp(0, 0, 1200, 1.5);
    sim.stomp(0, 0, 1200, 1.5);
    advance(sim, 300);

    expect(sim.membrane.sample(0, 0, sample).cell).toBe(CELL_VOID);
    expect(sim.falls).toBeGreaterThan(0);
    // The rubber round the patch took the same blows and is still there.
    expect(sim.membrane.sample(3.5, 0, sample).cell).toBe(CELL_FREE);
  });

  it('puts the floor back when the game is reset', () => {
    const sim = glassDrum();
    const whole = sim.membrane.freeCount;
    advance(sim, SETTLE);
    advance(sim, FULL_CHARGE + 120, (n) => (sim.input.stomp = n < FULL_CHARGE));
    expect(sim.membrane.freeCount).toBeLessThan(whole);

    sim.reset();

    expect(sim.membrane.freeCount).toBe(whole);
    expect(advance(sim, SETTLE)).toBe(0);
    expect(sim.player.ball.grounded).toBe(true);
  });

  it('costs an arena without glass nothing', () => {
    const sim = new Simulation(
      drumLayout({ ...DRUM, gelPatches: [{ x: 4, z: 0, radius: 2, material: GEL }] }),
    );
    const built = sim.membrane.layoutVersion;
    advance(sim, SETTLE);

    const torn = advance(sim, FULL_CHARGE + 240, (n) => (sim.input.stomp = n < FULL_CHARGE));

    expect(torn).toBe(0);
    expect(sim.membrane.torn).toEqual([]);
    expect(sim.membrane.layoutVersion).toBe(built);
    expect(tears(sim.drainEvents())).toEqual([]);
  });
});

describe('drawing a torn floor', () => {
  /** What the view has stored for a node: how far inside the membrane, and inside the glass. */
  function stored(view: MembraneView, node: number): { membrane: number; glass: number } {
    const { uRegions, uMaterials } = view.mesh.material.uniforms;
    const regions = (uRegions.value as { image: { data: Uint8Array } }).image.data;
    const materials = (uMaterials.value as { image: { data: Uint8Array } }).image.data;
    return { membrane: regions[node * 4], glass: materials[node * 4 + 3] };
  }

  // Distances are stored with 128 as the edge: more is inside, less is outside.
  it('marks where the glass is', () => {
    const layout = drumLayout({
      ...DRUM,
      gelPatches: [{ x: 0, z: 0, radius: 2.5, material: GLASS }],
    });
    const view = new MembraneView(new Membrane(layout, DT));

    expect(stored(view, MIDDLE[0]).glass).toBeGreaterThan(200);
    expect(stored(view, MIDDLE[0] + 20).glass).toBeLessThan(50);
  });

  it('redraws the outlines by itself the next time it is synced after a tear', () => {
    const glass = floorOf(GLASS);
    const view = new MembraneView(glass);
    expect(stored(view, MIDDLE[0]).membrane).toBeGreaterThan(200);

    strike(glass);
    tornOver(glass, 60);
    expect(glass.cells[MIDDLE[0]]).toBe(CELL_VOID);
    view.sync(0);

    expect(stored(view, MIDDLE[0]).membrane).toBeLessThan(128);
    expect(stored(view, MIDDLE[0]).glass).toBeLessThan(128);
  });
});
