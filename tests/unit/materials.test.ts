import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../../src/sim/constants';
import { drumLayout, sheetLayout } from '../../src/sim/layout';
import { DRUMSKIN, GEL, MATERIALS, RUBBER, SLACK, densityOf } from '../../src/sim/materials';
import { COURANT_LIMIT, Membrane } from '../../src/sim/membrane';

/** How far a straight pulse travels in one second on a sheet of one material. */
function distanceInOneSecond(material: number): number {
  const layout = sheetLayout(160, 0.25);
  layout.materials.fill(material);
  const membrane = new Membrane(layout, SIM_DT);
  const speed = MATERIALS[material].speed;
  const half = (layout.size - 1) / 2;

  // A wide bump moving along +x, the same on every row.
  for (let z = 1; z < layout.size - 1; z++) {
    for (let x = 1; x < layout.size - 1; x++) {
      const offset = (x - half) * 0.25 + 10;
      const bump = 0.2 * Math.exp(-(offset * offset) / 2);
      membrane.height[z * layout.size + x] = bump;
      membrane.velocity[z * layout.size + x] = speed * offset * bump;
    }
  }
  for (let n = 0; n < 120; n++) membrane.step();

  let weight = 0;
  let moment = 0;
  const row = Math.floor(layout.size / 2) * layout.size;
  for (let x = 1; x < layout.size - 1; x++) {
    const h = membrane.height[row + x];
    weight += h * h;
    moment += h * h * (x - half) * 0.25;
  }
  return moment / weight + 10;
}

/** Share of a stomp's energy left after two seconds. */
function energyLeft(material: number): number {
  const membrane = new Membrane(
    drumLayout({ size: 64, spacing: 0.32, radius: 9, rimWidth: 0.9, floor: material }),
    SIM_DT,
  );
  membrane.applyImpulse(0, 0, -300, 1.5);
  for (let n = 0; n < 30; n++) membrane.step();
  const early = membrane.energy().total;
  for (let n = 0; n < 240; n++) membrane.step();
  return membrane.energy().total / early;
}

describe('floor materials', () => {
  it('each carries a wave at its own speed', () => {
    // Gel is left out: it damps the pulse away before it has gone far enough to time.
    for (const id of [RUBBER, DRUMSKIN, SLACK]) {
      const speed = MATERIALS[id].speed;
      expect(Math.abs(distanceInOneSecond(id) - speed)).toBeLessThan(speed * 0.12);
    }
  });

  it('are ordered from slack, the slowest, to drumskin, the fastest', () => {
    const speeds = [SLACK, GEL, RUBBER, DRUMSKIN].map((id) => MATERIALS[id].speed);
    expect([...speeds].sort((a, b) => a - b)).toEqual(speeds);
  });

  it('are heavier the slower they are', () => {
    expect(densityOf(MATERIALS[SLACK])).toBeGreaterThan(densityOf(MATERIALS[RUBBER]));
    expect(densityOf(MATERIALS[DRUMSKIN])).toBeLessThan(densityOf(MATERIALS[RUBBER]));
  });

  it('all stay under the speed the grid can carry', () => {
    for (const material of MATERIALS) {
      expect((material.speed * SIM_DT) / 0.32).toBeLessThan(COURANT_LIMIT / 1.5);
    }
  });

  it('drumskin keeps a wave going far longer than rubber, and gel kills it', () => {
    const skin = energyLeft(DRUMSKIN);
    const rubber = energyLeft(RUBBER);
    const gel = energyLeft(GEL);
    expect(skin).toBeGreaterThan(rubber * 1.3);
    expect(rubber).toBeGreaterThan(gel * 20);
  });
});

describe('painting materials into a layout', () => {
  it('fills the floor with the material asked for', () => {
    const layout = drumLayout({
      size: 64,
      spacing: 0.5,
      radius: 12,
      rimWidth: 1.5,
      floor: DRUMSKIN,
    });
    const centre = 32 * 64 + 32;
    expect(layout.materials[centre]).toBe(DRUMSKIN);
  });

  it('paints patches of any material over it, later ones on top', () => {
    const layout = drumLayout({
      size: 64,
      spacing: 0.5,
      radius: 12,
      rimWidth: 1.5,
      gelPatches: [
        { x: 0.25, z: 0.25, radius: 3 },
        { x: 0.25, z: 0.25, radius: 1.5, material: SLACK },
      ],
    });
    const at = (x: number, z: number) =>
      layout.materials[Math.round(z / 0.5 + 31.5) * 64 + Math.round(x / 0.5 + 31.5)];
    expect(at(0.25, 0.25)).toBe(SLACK);
    expect(at(2.25, 0.25)).toBe(GEL);
    expect(at(6.25, 0.25)).toBe(RUBBER);
  });
});
