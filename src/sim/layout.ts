import { GEL, RUBBER } from './materials';

/** No membrane here: outside the arena, or a tear. Edges next to it move freely. */
export const CELL_VOID = 0;
/** Ordinary membrane that the solver moves. */
export const CELL_FREE = 1;
/** Membrane clamped at rest height. Waves reflect off it upside down. */
export const CELL_PINNED = 2;

/**
 * Static description of an arena: which nodes of the square grid carry
 * membrane, and what it is made of. Nodes are stored row by row, so the node
 * at column `x`, row `z` lives at index `z * size + x`.
 */
export interface ArenaLayout {
  /** Nodes per side. */
  readonly size: number;
  /** Distance between neighbouring nodes in metres. */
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

/** World coordinate of a node along either axis. The grid is centred on the origin. */
export function nodeCoord(layout: ArenaLayout, index: number): number {
  return (index - (layout.size - 1) / 2) * layout.spacing;
}

/**
 * Calls `visit` for every node within `radius` of a world position, skipping
 * the outermost ring of the grid, which always stays void.
 */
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
}

/** A stretch of the rim, given by the direction of its middle and its angular width, in radians. */
export interface Arc {
  angle: number;
  width: number;
}

export interface DrumOptions {
  size: number;
  spacing: number;
  /** Outer radius of the membrane, including the rim. */
  radius: number;
  /** Width of the clamped band along the edge. */
  rimWidth: number;
  gelPatches?: readonly Patch[];
  /**
   * Stretches where the rim is missing. There the membrane runs out to its
   * edge unclamped and simply ends: nothing stops a ball going over.
   */
  gaps?: readonly Arc[];
}

/** Smallest difference between two directions, in radians. */
function angleBetween(a: number, b: number): number {
  const turn = Math.PI * 2;
  const difference = (((a - b) % turn) + turn) % turn;
  return Math.min(difference, turn - difference);
}

/** A circular membrane clamped along its rim, like a drum head. */
export function drumLayout(options: DrumOptions): ArenaLayout {
  const { size, spacing, radius, rimWidth, gelPatches = [], gaps = [] } = options;
  const layout = emptyLayout(size, spacing);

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
    forEachNodeInDisc(layout, patch.x, patch.z, patch.radius, (i) => (layout.materials[i] = GEL));
  }
  return layout;
}
