import { describe, expect, it } from 'vitest';
import {
  CELL_FREE,
  CELL_PINNED,
  CELL_VOID,
  drumLayout,
  emptyLayout,
  nodeCoord,
  sheetLayout,
} from '../../src/sim/layout';
import { GEL, RUBBER } from '../../src/sim/materials';

function nodeAt(layout: { size: number; spacing: number }, x: number, z: number): number {
  const half = (layout.size - 1) / 2;
  return (
    Math.round(z / layout.spacing + half) * layout.size + Math.round(x / layout.spacing + half)
  );
}

describe('layouts', () => {
  it('centres the grid on the origin', () => {
    const layout = emptyLayout(5, 2);
    expect(nodeCoord(layout, 0)).toBe(-4);
    expect(nodeCoord(layout, 2)).toBe(0);
    expect(nodeCoord(layout, 4)).toBe(4);
  });

  it('rejects nonsense dimensions', () => {
    expect(() => emptyLayout(2, 1)).toThrow();
    expect(() => emptyLayout(16, 0)).toThrow();
  });

  it('builds a sheet with an empty outer ring', () => {
    const layout = sheetLayout(8, 1);
    expect(layout.cells[0]).toBe(CELL_VOID);
    expect(layout.cells[7]).toBe(CELL_VOID);
    expect(layout.cells[8]).toBe(CELL_VOID);
    expect(layout.cells[9]).toBe(CELL_FREE);
    expect(layout.cells.filter((c) => c === CELL_FREE)).toHaveLength(36);
  });

  describe('drum', () => {
    const drum = drumLayout({
      size: 64,
      spacing: 0.5,
      radius: 12,
      rimWidth: 1.5,
      gelPatches: [{ x: 4, z: 0, radius: 2 }],
    });

    it('is free in the middle, pinned at the rim and empty outside', () => {
      expect(drum.cells[nodeAt(drum, 0, 0)]).toBe(CELL_FREE);
      expect(drum.cells[nodeAt(drum, 10, 0)]).toBe(CELL_FREE);
      expect(drum.cells[nodeAt(drum, 11.25, 0)]).toBe(CELL_PINNED);
      expect(drum.cells[nodeAt(drum, 0, -11.25)]).toBe(CELL_PINNED);
      expect(drum.cells[nodeAt(drum, 13.25, 0)]).toBe(CELL_VOID);
      expect(drum.cells[nodeAt(drum, 9.25, 9.25)]).toBe(CELL_VOID);
    });

    it('paints gel only inside its patches', () => {
      expect(drum.materials[nodeAt(drum, 4.25, 0.25)]).toBe(GEL);
      expect(drum.materials[nodeAt(drum, 0.25, 0.25)]).toBe(RUBBER);
      expect(drum.materials[nodeAt(drum, 7.25, 0.25)]).toBe(RUBBER);
    });

    it('leaves the rim out where a gap is asked for', () => {
      const gapped = drumLayout({
        size: 64,
        spacing: 0.5,
        radius: 12,
        rimWidth: 1.5,
        gaps: [{ angle: Math.PI / 2, width: 0.6 }],
      });
      // Towards +z the membrane now runs free right up to its edge...
      expect(gapped.cells[nodeAt(gapped, 0.25, 11.25)]).toBe(CELL_FREE);
      expect(gapped.cells[nodeAt(gapped, 0.25, 13.25)]).toBe(CELL_VOID);
      // ...while everywhere else the rim is still clamped.
      expect(gapped.cells[nodeAt(gapped, 11.25, 0.25)]).toBe(CELL_PINNED);
      expect(gapped.cells[nodeAt(gapped, 0.25, -11.25)]).toBe(CELL_PINNED);
      expect(gapped.cells[nodeAt(gapped, -11.25, 0.25)]).toBe(CELL_PINNED);
    });

    it('handles a gap that straddles the point where angles wrap round', () => {
      const gapped = drumLayout({
        size: 64,
        spacing: 0.5,
        radius: 12,
        rimWidth: 1.5,
        gaps: [{ angle: Math.PI, width: 0.6 }],
      });
      expect(gapped.cells[nodeAt(gapped, -11.25, 0.25)]).toBe(CELL_FREE);
      expect(gapped.cells[nodeAt(gapped, -11.25, -0.25)]).toBe(CELL_FREE);
      expect(gapped.cells[nodeAt(gapped, 11.25, 0.25)]).toBe(CELL_PINNED);
    });

    it('refuses a radius that would touch the edge of the grid', () => {
      expect(() => drumLayout({ size: 32, spacing: 1, radius: 16, rimWidth: 1 })).toThrow(/fit/);
    });
  });
});
