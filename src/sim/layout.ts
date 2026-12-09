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

/** Skips the outermost ring of the grid, which always stays void. `x` and `z` are in metres. */
function forEachInnerNode(
  layout: ArenaLayout,
  visit: (index: number, x: number, z: number) => void,
): void {
  const { size } = layout;
  for (let row = 1; row < size - 1; row++) {
    const z = nodeCoord(layout, row);
    for (let column = 1; column < size - 1; column++) {
      visit(row * size + column, nodeCoord(layout, column), z);
    }
  }
}

function forEachNodeInDisc(
  layout: ArenaLayout,
  cx: number,
  cz: number,
  radius: number,
  visit: (index: number) => void,
): void {
  forEachInnerNode(layout, (i, x, z) => {
    const dx = x - cx;
    const dz = z - cz;
    if (dx * dx + dz * dz <= radius * radius) visit(i);
  });
}

/** Centred on the origin, with semi-axes `a` along x and `b` along z. */
function forEachNodeInEllipse(
  layout: ArenaLayout,
  a: number,
  b: number,
  visit: (index: number) => void,
): void {
  forEachInnerNode(layout, (i, x, z) => {
    if ((x * x) / (a * a) + (z * z) / (b * b) <= 1) visit(i);
  });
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

/** What every arena shape takes. */
export interface FloorOptions {
  size: number;
  spacing: number;
  /** Round patches of another material, painted in order. */
  gelPatches?: readonly Patch[];
  /** Material of the floor outside any patch. Rubber if left out. */
  floor?: number;
}

export interface DrumOptions extends FloorOptions {
  /** Including the rim. */
  radius: number;
  rimWidth: number;
  /** Where the rim is missing, the membrane runs out to an open edge. */
  gaps?: readonly Arc[];
}

export interface RingOptions extends DrumOptions {
  /** Radius of the hole in the middle. Its edge is open. */
  hole: number;
}

export interface RaftOptions extends FloorOptions {
  /** Along x, including the rails. */
  width: number;
  /** Along z. */
  depth: number;
  /** Width of the clamped band at each end of the long axis. */
  railWidth: number;
}

export interface EllipseOptions extends FloorOptions {
  /** Semi-axis along x, including the rim. */
  a: number;
  /** Semi-axis along z, including the rim. */
  b: number;
  rimWidth: number;
  /** Where the rim is missing, the membrane runs out to an open edge. */
  gaps?: readonly Arc[];
}

/** Smallest difference between two directions, in radians. */
function angleBetween(a: number, b: number): number {
  const turn = Math.PI * 2;
  const difference = (((a - b) % turn) + turn) % turn;
  return Math.min(difference, turn - difference);
}

/** A grid with no membrane on it yet, only the floor material. */
function blankFloor(options: FloorOptions): ArenaLayout {
  const layout = emptyLayout(options.size, options.spacing);
  layout.materials.fill(options.floor ?? RUBBER);
  return layout;
}

/** `extent` is how far the shape reaches from the centre along an axis, in metres. */
function checkFit(layout: ArenaLayout, what: string, extent: number): void {
  const reach = nodeCoord(layout, layout.size - 2);
  if (extent > reach) {
    throw new Error(`${what} ${extent} does not fit the grid (max ${reach.toFixed(2)})`);
  }
}

/** Frees the clamped nodes that lie in the direction of a gap, as seen from the centre. */
function openGaps(layout: ArenaLayout, gaps: readonly Arc[] = []): void {
  if (gaps.length === 0) return;
  forEachInnerNode(layout, (i, x, z) => {
    if (layout.cells[i] !== CELL_PINNED) return;
    const direction = Math.atan2(z, x);
    if (gaps.some((gap) => angleBetween(direction, gap.angle) <= gap.width / 2)) {
      layout.cells[i] = CELL_FREE;
    }
  });
}

function paintPatches(layout: ArenaLayout, patches: readonly Patch[] = []): void {
  for (const patch of patches) {
    paintPatch(layout, patch);
  }
}

export function drumLayout(options: DrumOptions): ArenaLayout {
  const { radius, rimWidth } = options;
  const layout = blankFloor(options);
  checkFit(layout, 'drum radius', radius);

  forEachNodeInDisc(layout, 0, 0, radius, (i) => (layout.cells[i] = CELL_PINNED));
  forEachNodeInDisc(layout, 0, 0, radius - rimWidth, (i) => (layout.cells[i] = CELL_FREE));

  openGaps(layout, options.gaps);
  paintPatches(layout, options.gelPatches);
  return layout;
}

/** A drum with a round hole in the middle, so the floor has an open edge on the inside too. */
export function ringLayout(options: RingOptions): ArenaLayout {
  const { radius, rimWidth, hole } = options;
  if (hole >= radius - rimWidth) {
    throw new Error(`ring hole ${hole} leaves no floor inside a rim at ${radius - rimWidth}`);
  }
  const layout = drumLayout(options);
  if (hole > 0) forEachNodeInDisc(layout, 0, 0, hole, (i) => (layout.cells[i] = CELL_VOID));
  return layout;
}

/**
 * A rectangle with its long axis along x. The two short ends are clamped rails; the long
 * sides have no rim, and the membrane runs free right up to its edge.
 */
export function raftLayout(options: RaftOptions): ArenaLayout {
  const { width, depth, railWidth } = options;
  const layout = blankFloor(options);
  checkFit(layout, 'raft half-width', width / 2);
  checkFit(layout, 'raft half-depth', depth / 2);

  forEachInnerNode(layout, (i, x, z) => {
    if (Math.abs(x) > width / 2 || Math.abs(z) > depth / 2) return;
    layout.cells[i] = Math.abs(x) > width / 2 - railWidth ? CELL_PINNED : CELL_FREE;
  });

  paintPatches(layout, options.gelPatches);
  return layout;
}

/**
 * An ellipse with a clamped rim. The free floor is the ellipse whose semi-axes are both
 * `rimWidth` shorter, so the rim is `rimWidth` wide at the ends of the axes and close to
 * that in between.
 */
export function ellipseLayout(options: EllipseOptions): ArenaLayout {
  const { a, b, rimWidth } = options;
  const layout = blankFloor(options);
  checkFit(layout, 'ellipse semi-axis', Math.max(a, b));
  if (rimWidth >= Math.min(a, b)) {
    throw new Error(`ellipse rim ${rimWidth} leaves no floor inside semi-axes ${a} and ${b}`);
  }

  forEachNodeInEllipse(layout, a, b, (i) => (layout.cells[i] = CELL_PINNED));
  forEachNodeInEllipse(layout, a - rimWidth, b - rimWidth, (i) => (layout.cells[i] = CELL_FREE));

  openGaps(layout, options.gaps);
  paintPatches(layout, options.gelPatches);
  return layout;
}
