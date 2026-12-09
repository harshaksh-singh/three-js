import { GEL, RUBBER } from './materials';

/** No membrane here: outside the arena, or a tear. Edges next to it move freely. */
export const CELL_VOID = 0;
/** Ordinary membrane that the solver moves. */
export const CELL_FREE = 1;
/** Membrane clamped at rest height. Waves reflect off it upside down. */
export const CELL_PINNED = 2;

/** Nodes are stored row by row: column `x`, row `z` is at index `z * size + x`. */
export interface ArenaLayout {
  readonly size: number;
  /** Metres between neighbouring nodes. */
  readonly spacing: number;
  readonly cells: Uint8Array;
  readonly materials: Uint8Array;
}

export function emptyLayout(size: number, spacing: number): ArenaLayout {
  if (!Number.isInteger(size) || size < 4) throw new Error(`layout size must be >= 4, got ${size}`);
  if (!(spacing > 0)) throw new Error(`layout spacing must be positive, got ${spacing}`);
  return {
    size,
    spacing,
    cells: new Uint8Array(size * size),
    materials: new Uint8Array(size * size).fill(RUBBER),
  };
}

/** The grid is centred on the origin. */
export function nodeCoord(layout: ArenaLayout, index: number): number {
  return (index - (layout.size - 1) / 2) * layout.spacing;
}

/** Skips the outermost ring of the grid, which always stays void. */
function forEachNodeInDisc(
  layout: ArenaLayout,
  cx: number,
  cz: number,
  radius: number,
  visit: (index: number) => void,
): void {
  const { size } = layout;
  for (let z = 1; z < size - 1; z++) {
    const dz = nodeCoord(layout, z) - cz;
    for (let x = 1; x < size - 1; x++) {
      const dx = nodeCoord(layout, x) - cx;
      if (dx * dx + dz * dz <= radius * radius) visit(z * size + x);
    }
  }
}

export function paintPatch(layout: ArenaLayout, patch: Patch): void {
  const material = patch.material ?? GEL;
  forEachNodeInDisc(
    layout,
    patch.x,
    patch.z,
    patch.radius,
    (i) => (layout.materials[i] = material),
  );
}

/** A square sheet that fills the grid and has open edges all round. */
export function sheetLayout(size: number, spacing: number): ArenaLayout {
  const layout = emptyLayout(size, spacing);
  for (let z = 1; z < size - 1; z++) {
    layout.cells.fill(CELL_FREE, z * size + 1, z * size + size - 1);
  }
  return layout;
}

export interface Patch {
  x: number;
  z: number;
  radius: number;
  /** Material id. Gel if left out. */
  material?: number;
}

/** Direction of its middle and angular width, in radians. */
export interface Arc {
  angle: number;
  width: number;
}

export interface DrumOptions {
  size: number;
  spacing: number;
  /** Including the rim. */
  radius: number;
  rimWidth: number;
  /** Round patches of another material, painted in order. */
  gelPatches?: readonly Patch[];
  /** Material of the floor outside any patch. Rubber if left out. */
  floor?: number;
  /** Where the rim is missing, the membrane runs out to an open edge. */
  gaps?: readonly Arc[];
}

/** Smallest difference between two directions, in radians. */
function angleBetween(a: number, b: number): number {
  const turn = Math.PI * 2;
  const difference = (((a - b) % turn) + turn) % turn;
  return Math.min(difference, turn - difference);
}

export function drumLayout(options: DrumOptions): ArenaLayout {
  const { size, spacing, radius, rimWidth, gelPatches = [], gaps = [], floor = RUBBER } = options;
  const layout = emptyLayout(size, spacing);
  layout.materials.fill(floor);

  const reach = nodeCoord(layout, size - 2);
  if (radius > reach) {
    throw new Error(`drum radius ${radius} does not fit the grid (max ${reach.toFixed(2)})`);
  }

  forEachNodeInDisc(layout, 0, 0, radius, (i) => (layout.cells[i] = CELL_PINNED));
  forEachNodeInDisc(layout, 0, 0, radius - rimWidth, (i) => (layout.cells[i] = CELL_FREE));

  if (gaps.length > 0) {
    for (let i = 0; i < layout.cells.length; i++) {
      if (layout.cells[i] !== CELL_PINNED) continue;
      const direction = Math.atan2(
        nodeCoord(layout, Math.floor(i / size)),
        nodeCoord(layout, i % size),
      );
      if (gaps.some((gap) => angleBetween(direction, gap.angle) <= gap.width / 2)) {
        layout.cells[i] = CELL_FREE;
      }
    }
  }

  for (const patch of gelPatches) {
    paintPatch(layout, patch);
  }
  return layout;
}
