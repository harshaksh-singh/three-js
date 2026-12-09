import { describe, expect, it } from 'vitest';
import { ARENAS } from '../../src/sim/arenas';
import { SIM_DT } from '../../src/sim/constants';
import {
  CELL_FREE,
  CELL_PINNED,
  CELL_VOID,
  ellipseLayout,
  raftLayout,
  ringLayout,
  type ArenaLayout,
} from '../../src/sim/layout';
import { DRUMSKIN, GEL, MATERIALS, SLACK } from '../../src/sim/materials';
import { Membrane, createSurfaceSample } from '../../src/sim/membrane';
import { Simulation } from '../../src/sim/simulation';

/** Index of the node nearest a point given in metres. */
function nodeAt(layout: ArenaLayout, x: number, z: number): number {
  const half = (layout.size - 1) / 2;
  return (
    Math.round(z / layout.spacing + half) * layout.size + Math.round(x / layout.spacing + half)
  );
}

/** Evenly spaced points on a circle about the centre. */
function pointsOnRing(radius: number, count = 64): { x: number; z: number }[] {
  return Array.from({ length: count }, (_, n) => {
    const angle = (n / count) * Math.PI * 2;
    return { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius };
  });
}

// With 64 nodes half a metre apart, nodes sit at ±0.25, ±0.75 and so on, out to 15.25.
const GRID = { size: 64, spacing: 0.5 };

describe('raft', () => {
  const raft = raftLayout({ ...GRID, width: 24, depth: 12, railWidth: 1.5 });

  it('is free in the middle and all the way along its length', () => {
    expect(raft.cells[nodeAt(raft, 0.25, 0.25)]).toBe(CELL_FREE);
    expect(raft.cells[nodeAt(raft, 10.25, 0.25)]).toBe(CELL_FREE);
    expect(raft.cells[nodeAt(raft, -10.25, 0.25)]).toBe(CELL_FREE);
  });

  it('has a clamped rail across each short end', () => {
    for (const z of [-5.75, 0.25, 5.75]) {
      expect(raft.cells[nodeAt(raft, 11.25, z)]).toBe(CELL_PINNED);
      expect(raft.cells[nodeAt(raft, -11.25, z)]).toBe(CELL_PINNED);
    }
    expect(raft.cells[nodeAt(raft, 12.25, 0.25)]).toBe(CELL_VOID);
    expect(raft.cells[nodeAt(raft, -12.25, 0.25)]).toBe(CELL_VOID);
  });

  it('leaves the long sides free right up to the edge, with nothing beyond', () => {
    for (let x = -10.25; x <= 10.25; x += 0.5) {
      for (const side of [-1, 1]) {
        expect(raft.cells[nodeAt(raft, x, side * 5.75)]).toBe(CELL_FREE);
        expect(raft.cells[nodeAt(raft, x, side * 6.25)]).toBe(CELL_VOID);
      }
    }
  });

  it('takes a floor material and patches', () => {
    const painted = raftLayout({
      ...GRID,
      width: 24,
      depth: 12,
      railWidth: 1.5,
      floor: DRUMSKIN,
      gelPatches: [{ x: 4, z: 0, radius: 2 }],
    });
    expect(painted.materials[nodeAt(painted, 0.25, 0.25)]).toBe(DRUMSKIN);
    expect(painted.materials[nodeAt(painted, 4.25, 0.25)]).toBe(GEL);
  });

  it('refuses a rectangle that would touch the edge of the grid', () => {
    const small = { size: 32, spacing: 1, railWidth: 1 };
    expect(() => raftLayout({ ...small, width: 32, depth: 10 })).toThrow(/fit/);
    expect(() => raftLayout({ ...small, width: 10, depth: 32 })).toThrow(/fit/);
  });
});

describe('ellipse', () => {
  const shape = { ...GRID, a: 12, b: 7, rimWidth: 1.5 };
  const ellipse = ellipseLayout(shape);

  it('is free in the middle and pinned at the rim on both axes', () => {
    expect(ellipse.cells[nodeAt(ellipse, 0.25, 0.25)]).toBe(CELL_FREE);
    expect(ellipse.cells[nodeAt(ellipse, 9.75, 0.25)]).toBe(CELL_FREE);
    expect(ellipse.cells[nodeAt(ellipse, 0.25, 4.75)]).toBe(CELL_FREE);
    expect(ellipse.cells[nodeAt(ellipse, 11.25, 0.25)]).toBe(CELL_PINNED);
    expect(ellipse.cells[nodeAt(ellipse, -11.25, 0.25)]).toBe(CELL_PINNED);
    expect(ellipse.cells[nodeAt(ellipse, 0.25, 6.25)]).toBe(CELL_PINNED);
    expect(ellipse.cells[nodeAt(ellipse, 0.25, -6.25)]).toBe(CELL_PINNED);
  });

  it('is empty outside, and narrower across than along', () => {
    expect(ellipse.cells[nodeAt(ellipse, 12.25, 0.25)]).toBe(CELL_VOID);
    expect(ellipse.cells[nodeAt(ellipse, 0.25, 7.25)]).toBe(CELL_VOID);
    // Inside a circle of radius 12, but outside the ellipse.
    expect(ellipse.cells[nodeAt(ellipse, 0.25, 9.25)]).toBe(CELL_VOID);
    expect(ellipse.cells[nodeAt(ellipse, 9.25, 5.25)]).toBe(CELL_VOID);
  });

  it('leaves the rim out where a gap is asked for', () => {
    const gapped = ellipseLayout({ ...shape, gaps: [{ angle: Math.PI / 2, width: 0.6 }] });
    expect(gapped.cells[nodeAt(gapped, 0.25, 6.25)]).toBe(CELL_FREE);
    expect(gapped.cells[nodeAt(gapped, 0.25, 7.25)]).toBe(CELL_VOID);
    expect(gapped.cells[nodeAt(gapped, 0.25, -6.25)]).toBe(CELL_PINNED);
    expect(gapped.cells[nodeAt(gapped, 11.25, 0.25)]).toBe(CELL_PINNED);
    expect(gapped.cells[nodeAt(gapped, -11.25, 0.25)]).toBe(CELL_PINNED);
  });

  it('takes a floor material and patches', () => {
    const painted = ellipseLayout({
      ...shape,
      floor: DRUMSKIN,
      gelPatches: [{ x: 4, z: 0, radius: 2, material: SLACK }],
    });
    expect(painted.materials[nodeAt(painted, 0.25, 0.25)]).toBe(DRUMSKIN);
    expect(painted.materials[nodeAt(painted, 4.25, 0.25)]).toBe(SLACK);
  });

  it('refuses an ellipse that would touch the edge of the grid', () => {
    const small = { size: 32, spacing: 1, rimWidth: 1 };
    expect(() => ellipseLayout({ ...small, a: 16, b: 8 })).toThrow(/fit/);
    expect(() => ellipseLayout({ ...small, a: 8, b: 16 })).toThrow(/fit/);
  });

  it('refuses a rim as wide as the ellipse is narrow', () => {
    expect(() => ellipseLayout({ ...GRID, a: 12, b: 2, rimWidth: 2 })).toThrow(/no floor/);
  });
});

describe('ring', () => {
  const shape = { ...GRID, radius: 12, rimWidth: 1.5, hole: 3 };
  const ring = ringLayout(shape);

  it('has nothing in the hole', () => {
    expect(ring.cells[nodeAt(ring, 0.25, 0.25)]).toBe(CELL_VOID);
    expect(ring.cells[nodeAt(ring, 2.75, 0.25)]).toBe(CELL_VOID);
    expect(ring.cells[nodeAt(ring, -1.75, -1.75)]).toBe(CELL_VOID);
  });

  it('is free from the edge of the hole out to the rim', () => {
    // The first node outside the hole is free, not clamped: the inner edge is open.
    expect(ring.cells[nodeAt(ring, 3.25, 0.25)]).toBe(CELL_FREE);
    expect(ring.cells[nodeAt(ring, 0.25, -3.25)]).toBe(CELL_FREE);
    expect(ring.cells[nodeAt(ring, 10.25, 0.25)]).toBe(CELL_FREE);
  });

  it('keeps the rim and the empty outside of a drum', () => {
    expect(ring.cells[nodeAt(ring, 11.25, 0.25)]).toBe(CELL_PINNED);
    expect(ring.cells[nodeAt(ring, 0.25, -11.25)]).toBe(CELL_PINNED);
    expect(ring.cells[nodeAt(ring, 13.25, 0.25)]).toBe(CELL_VOID);
  });

  it('takes the gaps, floor and patches a drum does', () => {
    const dressed = ringLayout({
      ...shape,
      floor: DRUMSKIN,
      gaps: [{ angle: Math.PI / 2, width: 0.6 }],
      gelPatches: [{ x: 7, z: 0, radius: 2 }],
    });
    expect(dressed.cells[nodeAt(dressed, 0.25, 11.25)]).toBe(CELL_FREE);
    expect(dressed.cells[nodeAt(dressed, 0.25, -11.25)]).toBe(CELL_PINNED);
    expect(dressed.materials[nodeAt(dressed, 0.25, 7.25)]).toBe(DRUMSKIN);
    expect(dressed.materials[nodeAt(dressed, 7.25, 0.25)]).toBe(GEL);
  });

  it('refuses a hole that reaches the rim', () => {
    expect(() => ringLayout({ ...shape, hole: 10.5 })).toThrow(/no floor/);
  });

  it('refuses a radius that would touch the edge of the grid', () => {
    expect(() => ringLayout({ size: 32, spacing: 1, radius: 16, rimWidth: 1, hole: 3 })).toThrow(
      /fit/,
    );
  });
});

describe('arenas', () => {
  it('start with the Drum and have ids of their own', () => {
    const ids = ARENAS.map((arena) => arena.id);
    expect(ids[0]).toBe('drum');
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('Whisper Hall brings a stomp at one focus together again at the other', () => {
    const hall = ARENAS.find((arena) => arena.id === 'hall')!;
    const membrane = new Membrane(hall.build(), SIM_DT);
    const sample = createSurfaceSample();
    // Foci of the free floor, whose semi-axes are 12.6 m and 7.6 m.
    const focus = Math.sqrt(12.6 ** 2 - 7.6 ** 2);
    const probes = [
      { x: focus, z: 0 },
      { x: focus, z: 3 },
      { x: 8, z: 4 },
    ];
    const peaks = probes.map(() => 0);

    membrane.applyImpulse(-focus, 0, -300, 1.5);
    for (let n = 0; n < 360; n++) {
      membrane.step();
      // The first 1.2 s is the wave going straight past; what comes after is off the rim.
      if (n * SIM_DT < 1.2) continue;
      probes.forEach(({ x, z }, k) => {
        peaks[k] = Math.max(peaks[k], Math.abs(membrane.sample(x, z, sample).height));
      });
    }

    expect(peaks[0]).toBeGreaterThan(peaks[1] * 2);
    expect(peaks[0]).toBeGreaterThan(peaks[2] * 2);
  });

  for (const arena of ARENAS) {
    describe(arena.name, () => {
      const layout = arena.build();
      const cellAt = (x: number, z: number) => layout.cells[nodeAt(layout, x, z)];
      const materialAt = (x: number, z: number) =>
        MATERIALS[layout.materials[nodeAt(layout, x, z)]];

      it('builds a membrane', () => {
        expect(() => new Membrane(arena.build(), SIM_DT)).not.toThrow();
      });

      it('starts the player on free membrane', () => {
        expect(cellAt(arena.start.x, arena.start.z)).toBe(CELL_FREE);
      });

      it('drops enemies onto free membrane all round the spawn ring', () => {
        for (const { x, z } of pointsOnRing(arena.spawnRing)) {
          expect(cellAt(x, z)).toBe(CELL_FREE);
        }
      });

      it('keeps floor that can break away clear of the start and the spawn ring', () => {
        expect(materialAt(arena.start.x, arena.start.z).tearsAt).toBeUndefined();
        for (const { x, z } of pointsOnRing(arena.spawnRing)) {
          expect(materialAt(x, z).tearsAt).toBeUndefined();
        }
      });

      it('holds the player up for three seconds', () => {
        const sim = new Simulation(arena.build(), {
          start: arena.start,
          spawnRing: arena.spawnRing,
        });
        for (let n = 0; n < 360; n++) sim.step();
        expect(sim.player.ball.grounded).toBe(true);
        expect(sim.falls).toBe(0);
      });
    });
  }
});
