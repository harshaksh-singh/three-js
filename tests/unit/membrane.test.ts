import { describe, expect, it } from 'vitest';
import { CELL_FREE, CELL_PINNED, CELL_VOID, drumLayout, sheetLayout } from '../../src/sim/layout';
import { GEL, MATERIALS } from '../../src/sim/materials';
import { COURANT_LIMIT, Membrane, createSurfaceSample } from '../../src/sim/membrane';
import {
  DT,
  extreme,
  launchPulse,
  lossless,
  middleRow,
  pulseCentre,
  run,
  seededRandom,
} from './helpers';

const SPEED = 9;

function smallDrum(palette = [lossless(SPEED)]): Membrane {
  return new Membrane(
    drumLayout({ size: 64, spacing: 0.32, radius: 9, rimWidth: 0.9 }),
    DT,
    palette,
  );
}

/** A 31.75 m sheet with open edges, wide enough for a pulse to travel and come back. */
function sheet(
  edit?: (layout: ReturnType<typeof sheetLayout>) => void,
  palette = [lossless(SPEED)],
) {
  const layout = sheetLayout(128, 0.25);
  edit?.(layout);
  return new Membrane(layout, DT, palette);
}

describe('construction', () => {
  it('refuses a layout whose outer ring is not empty', () => {
    const layout = sheetLayout(16, 0.5);
    layout.cells[3] = CELL_FREE;
    expect(() => new Membrane(layout, DT)).toThrow(/outer ring/);
  });

  it('refuses a material id that is not in the palette', () => {
    const layout = sheetLayout(16, 0.5);
    layout.materials.fill(7);
    expect(() => new Membrane(layout, DT)).toThrow(/unknown material/);
  });

  it('copies the layout, so later edits to it change nothing', () => {
    const layout = sheetLayout(16, 0.5);
    const membrane = new Membrane(layout, DT);
    layout.cells.fill(CELL_VOID);
    expect(membrane.freeCount).toBe(14 * 14);
  });
});

describe('stability', () => {
  it('reports the fastest wave speed the grid can carry', () => {
    const membrane = sheet();
    expect(membrane.speedLimit).toBeCloseTo((COURANT_LIMIT * 0.25) / DT, 6);
    expect(membrane.courant).toBeCloseTo((SPEED * DT) / 0.25, 6);
  });

  it('refuses a material faster than that limit', () => {
    const limit = (COURANT_LIMIT * 0.25) / DT;
    expect(() => sheet(undefined, [lossless(limit * 1.02)])).toThrow(/unstable/);
  });

  it('stays bounded just under the limit, even when started from noise', () => {
    const limit = (COURANT_LIMIT * 0.5) / DT;
    const membrane = new Membrane(sheetLayout(48, 0.5), DT, [lossless(limit * 0.98)]);
    const random = seededRandom(7);
    for (let i = 0; i < membrane.height.length; i++) {
      if (membrane.cells[i] === CELL_FREE) membrane.height[i] = random() * 2 - 1;
    }

    for (let n = 0; n < 4000; n++) membrane.step();

    expect(membrane.peakHeight()).toBeLessThan(10);
  });
});

describe('wave propagation', () => {
  it('moves a pulse at the wave speed of the material', () => {
    const membrane = sheet();
    launchPulse(membrane, -8, 1, 0.2, SPEED);

    run(membrane, 1);

    const travelled = pulseCentre(middleRow(membrane)) + 8;
    expect(travelled).toBeGreaterThan(SPEED * 0.98);
    expect(travelled).toBeLessThan(SPEED * 1.02);
  });

  it('keeps the shape of a pulse as it travels', () => {
    const membrane = sheet();
    launchPulse(membrane, -8, 1, 0.2, SPEED);

    run(membrane, 1);

    expect(extreme(middleRow(membrane)).height).toBeCloseTo(0.2, 2);
  });

  it('adds overlapping waves together', () => {
    const a = smallDrum();
    const b = smallDrum();
    const both = smallDrum();
    a.applyImpulse(-3, 1, -180, 1.2);
    b.applyImpulse(2, -2, -120, 1.5);
    both.applyImpulse(-3, 1, -180, 1.2);
    both.applyImpulse(2, -2, -120, 1.5);

    for (let n = 0; n < 240; n++) {
      a.step();
      b.step();
      both.step();
    }

    let worst = 0;
    for (let i = 0; i < both.height.length; i++) {
      worst = Math.max(worst, Math.abs(both.height[i] - (a.height[i] + b.height[i])));
    }
    expect(both.peakHeight()).toBeGreaterThan(0.05);
    expect(worst).toBeLessThan(1e-4);
  });

  it('gives identical results for identical input', () => {
    const a = smallDrum(MATERIALS.slice());
    const b = smallDrum(MATERIALS.slice());
    for (const m of [a, b]) {
      m.applyImpulse(1.1, -2.3, -200, 1.4);
      for (let n = 0; n < 300; n++) {
        if (n === 90) m.applyImpulse(-4, 0.5, -90, 1);
        m.step();
      }
    }
    expect(a.height).toEqual(b.height);
    expect(a.velocity).toEqual(b.velocity);
  });
});

describe('edges', () => {
  // The pulse starts in the middle, 15.6 m from the right-hand edge, so it is
  // back where it started after 2 * 15.6 / 9 seconds.
  const ROUND_TRIP = (2 * 15.625) / SPEED;

  it('flips a wave that reflects off a pinned edge', () => {
    const membrane = sheet((layout) => {
      for (let z = 1; z < layout.size - 1; z++) {
        layout.cells[z * layout.size + layout.size - 2] = CELL_PINNED;
      }
    });
    launchPulse(membrane, 0, 1, 0.2, SPEED);

    run(membrane, ROUND_TRIP);

    const peak = extreme(middleRow(membrane));
    expect(peak.height).toBeLessThan(-0.17);
    expect(Math.abs(peak.x)).toBeLessThan(0.75);
  });

  it('keeps a wave upright when it reflects off an open edge', () => {
    const membrane = sheet();
    launchPulse(membrane, 0, 1, 0.2, SPEED);

    run(membrane, ROUND_TRIP);

    const peak = extreme(middleRow(membrane));
    expect(peak.height).toBeGreaterThan(0.17);
    expect(Math.abs(peak.x)).toBeLessThan(0.75);
  });

  it('never moves pinned or empty nodes', () => {
    const membrane = smallDrum();
    membrane.applyImpulse(0, 0, -400, 2);
    for (let n = 0; n < 600; n++) membrane.step();

    for (let i = 0; i < membrane.cells.length; i++) {
      if (membrane.cells[i] !== CELL_FREE) {
        expect(membrane.height[i]).toBe(0);
        expect(membrane.velocity[i]).toBe(0);
      }
    }
  });
});

describe('materials', () => {
  // Fast material on the left, a material half as fast on the right.
  function twoHalves() {
    return sheet(
      (layout) => {
        for (let z = 0; z < layout.size; z++) {
          for (let x = layout.size / 2; x < layout.size; x++)
            layout.materials[z * layout.size + x] = 1;
        }
      },
      [lossless(SPEED), lossless(SPEED / 2)],
    );
  }

  it('splits a wave at a border the way the two wave speeds dictate', () => {
    const membrane = twoHalves();
    const amplitude = 0.2;
    launchPulse(membrane, -8, 1.6, amplitude, SPEED);

    run(membrane, 1.6);

    const row = middleRow(membrane);
    const reflected = extreme(row.filter((p) => p.x < -1));
    const transmitted = extreme(row.filter((p) => p.x > 0));

    // Going from speed c1 into c2: reflected = (c2 - c1) / (c1 + c2), transmitted = 2 * c2 / (c1 + c2).
    expect(reflected.height / amplitude).toBeCloseTo(-1 / 3, 1);
    expect(transmitted.height / amplitude).toBeCloseTo(2 / 3, 1);
  });

  it('slows the transmitted wave to the speed of the new material', () => {
    const membrane = twoHalves();
    launchPulse(membrane, -8, 1.6, 0.2, SPEED);

    run(membrane, 1.6);
    const before = pulseCentre(middleRow(membrane).filter((p) => p.x > 0));
    run(membrane, 0.4);
    const after = pulseCentre(middleRow(membrane).filter((p) => p.x > 0));

    expect((after - before) / 0.4).toBeCloseTo(SPEED / 2, 0);
    expect(Math.abs((after - before) / 0.4 - SPEED / 2)).toBeLessThan(0.25);
  });
});

describe('energy', () => {
  it('holds energy steady when nothing damps it', () => {
    const membrane = smallDrum();
    membrane.applyImpulse(-2, 1.5, -300, 1.5);
    const start = membrane.energy().total;

    let low = start;
    let high = start;
    for (let n = 0; n < 3000; n++) {
      membrane.step();
      const now = membrane.energy().total;
      low = Math.min(low, now);
      high = Math.max(high, now);
    }

    expect(start).toBeGreaterThan(0);
    expect(low / start).toBeGreaterThan(0.999);
    expect(high / start).toBeLessThan(1.001);
  });

  it('drains energy at the damping rate of the material', () => {
    const damping = 1;
    const membrane = smallDrum([{ name: 'lossy', speed: SPEED, damping }]);
    membrane.applyImpulse(-2, 1.5, -300, 1.5);

    run(membrane, 0.5);
    const early = membrane.energy().total;
    run(membrane, 2);
    const late = membrane.energy().total;

    const expected = Math.exp(-damping * 2);
    expect(late / early).toBeGreaterThan(expected * 0.8);
    expect(late / early).toBeLessThan(expected * 1.2);
  });

  it('loses waves much faster in gel than in rubber', () => {
    const rubber = smallDrum(MATERIALS.slice());
    const gel = new Membrane(
      (() => {
        const layout = drumLayout({ size: 64, spacing: 0.32, radius: 9, rimWidth: 0.9 });
        layout.materials.fill(GEL);
        return layout;
      })(),
      DT,
    );
    for (const m of [rubber, gel]) {
      m.applyImpulse(0, 0, -300, 1.5);
      run(m, 1);
    }
    const rubberLeft = rubber.energy().total;
    const gelLeft = gel.energy().total;
    expect(gelLeft).toBeLessThan(rubberLeft * 0.2);
  });
});

describe('forces and impulses', () => {
  it('puts the whole impulse into the membrane', () => {
    const membrane = smallDrum();
    expect(membrane.applyImpulse(1.3, -0.7, -150, 1.2)).toBe(true);
    expect(membrane.momentum()).toBeCloseTo(-150, 2);
  });

  it('still delivers the whole impulse across two materials and next to the rim', () => {
    const layout = drumLayout({
      size: 64,
      spacing: 0.32,
      radius: 9,
      rimWidth: 0.9,
      gelPatches: [{ x: 3, z: 0, radius: 2 }],
    });
    const membrane = new Membrane(layout, DT);

    membrane.applyImpulse(1.4, 0, 80, 1.5);
    membrane.applyImpulse(7.8, 0, 80, 1.5);

    expect(membrane.momentum()).toBeCloseTo(160, 2);
  });

  it('moves the surface more where the membrane is lighter', () => {
    const light = smallDrum([lossless(12)]);
    const heavy = smallDrum([lossless(6)]);
    light.applyImpulse(0, 0, -100, 1);
    heavy.applyImpulse(0, 0, -100, 1);

    const sample = createSurfaceSample();
    const lightSpeed = light.sample(0, 0, sample).velocity;
    const heavySpeed = heavy.sample(0, 0, sample).velocity;

    // Density goes with 1 / speed^2, so the light sheet is four times lighter.
    expect(lightSpeed / heavySpeed).toBeCloseTo(4, 3);
  });

  it('reports a miss when there is no membrane under the footprint', () => {
    const membrane = smallDrum();
    expect(membrane.applyImpulse(9.9, 9.9, -100, 0.5)).toBe(false);
    expect(membrane.applyForce(9.9, 9.9, -100, 0.5)).toBe(false);
    expect(membrane.momentum()).toBe(0);
  });

  it('turns a force held for one step into force * dt of momentum', () => {
    const membrane = smallDrum();
    membrane.applyForce(0, 0, -600, 1);
    membrane.step();
    expect(membrane.momentum()).toBeCloseTo(-600 * DT, 3);
  });

  it('forgets a force after the step it was applied in', () => {
    const membrane = smallDrum();
    membrane.applyForce(0, 0, -600, 1);
    membrane.step();
    const afterOne = membrane.momentum();
    // With no new force and nothing reaching the rim yet, momentum cannot change.
    membrane.step();
    expect(membrane.momentum()).toBeCloseTo(afterOne, 4);
  });

  it('settles into a dent under a steady weight, deepest right under it', () => {
    const membrane = smallDrum([{ name: 'thick', speed: SPEED, damping: 6 }]);
    for (let n = 0; n < 1200; n++) {
      membrane.applyForce(1, -1, -500, 0.8);
      membrane.step();
    }

    const sample = createSurfaceSample();
    const under = membrane.sample(1, -1, sample).height;
    expect(under).toBeLessThan(-0.1);
    expect(Math.abs(sample.velocity)).toBeLessThan(1e-3);
    expect(membrane.peakHeight()).toBeCloseTo(-under, 1);
    expect(membrane.sample(5, 3, sample).height).toBeGreaterThan(under / 2);
    expect(sample.height).toBeLessThan(0);
  });
});

describe('sampling', () => {
  function tilted(): Membrane {
    const membrane = new Membrane(sheetLayout(32, 0.5), DT);
    for (let z = 1; z < 31; z++) {
      for (let x = 1; x < 31; x++) {
        const wx = (x - 15.5) * 0.5;
        const wz = (z - 15.5) * 0.5;
        membrane.height[z * 32 + x] = 0.3 * wx - 0.1 * wz;
        membrane.velocity[z * 32 + x] = 2 * wx;
      }
    }
    return membrane;
  }

  it('interpolates height, velocity and slope between nodes', () => {
    const sample = tilted().sample(1.37, -2.21, createSurfaceSample());
    expect(sample.cell).toBe(CELL_FREE);
    expect(sample.height).toBeCloseTo(0.3 * 1.37 - 0.1 * -2.21, 5);
    expect(sample.velocity).toBeCloseTo(2 * 1.37, 5);
    expect(sample.slopeX).toBeCloseTo(0.3, 5);
    expect(sample.slopeZ).toBeCloseTo(-0.1, 5);
  });

  it('reports empty space outside the membrane', () => {
    const membrane = tilted();
    const sample = createSurfaceSample();
    expect(membrane.sample(40, 0, sample).cell).toBe(CELL_VOID);
    expect(membrane.sample(-7.74, 0, sample).cell).toBe(CELL_VOID);
    expect(sample.height).toBe(0);
  });

  it('does not let empty neighbours drag the height down at an open edge', () => {
    const membrane = tilted();
    // The last free column sits at x = 7.25; a little beyond it only empty nodes remain on one side.
    const sample = membrane.sample(7.35, 0.25, createSurfaceSample());
    expect(sample.cell).toBe(CELL_FREE);
    expect(sample.height).toBeCloseTo(0.3 * 7.25 - 0.1 * 0.25, 5);
  });

  it('reads the pinned rim as pinned', () => {
    const membrane = smallDrum();
    expect(membrane.sample(8.6, 0, createSurfaceSample()).cell).toBe(CELL_PINNED);
  });
});
