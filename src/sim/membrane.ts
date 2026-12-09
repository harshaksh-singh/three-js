import { TENSION } from './constants';
import { CELL_FREE, CELL_VOID, type ArenaLayout } from './layout';
import { MATERIALS, densityOf, type Material } from './materials';

/**
 * Largest Courant number (speed * dt / spacing) the explicit scheme survives
 * on a 2D grid. Above it the shortest wavelengths grow without bound.
 */
export const COURANT_LIMIT = Math.SQRT1_2;

export interface SurfaceSample {
  cell: number;
  height: number;
  /** m/s */
  velocity: number;
  /** Height change per metre along +x and +z. */
  slopeX: number;
  slopeZ: number;
}

export interface MembraneEnergy {
  kinetic: number;
  potential: number;
  total: number;
}

export function createSurfaceSample(): SurfaceSample {
  return { cell: CELL_VOID, height: 0, velocity: 0, slopeX: 0, slopeZ: 0 };
}

/**
 * A stretched membrane on a square grid, advanced with a fixed timestep.
 *
 * Each free node obeys   density * h_tt = TENSION * laplacian(h) - drag + load.
 * Tension is uniform and density varies per material, so wave speed is
 * sqrt(TENSION / density) and reflections at material borders come out of the
 * same update with no special cases.
 *
 * Edges: a pinned neighbour counts as height zero (the wave flips when it
 * reflects), a void neighbour is simply left out of the sum (the edge is free
 * and the wave reflects upright).
 */
export class Membrane {
  readonly size: number;
  readonly spacing: number;
  readonly dt: number;

  /** Metres from rest, one per node. */
  readonly height: Float32Array;
  /** m/s, one per node. */
  readonly velocity: Float32Array;
  /** Heights one step earlier, for blending when drawing. */
  readonly previousHeight: Float32Array;
  readonly cells: Uint8Array;
  readonly materials: Uint8Array;
  /** Indices of the nodes the most recent step tore away. */
  readonly torn: number[] = [];

  private readonly palette: readonly Material[];
  private readonly speedSq: Float32Array;
  private readonly drag: Float32Array;
  private readonly invDensity: Float32Array;
  /** 1 where membrane exists (free or pinned), 0 where it does not. */
  private readonly linked: Uint8Array;
  /** Acceleration from outside forces, consumed by the next step. */
  private readonly push: Float32Array;
  private free = new Uint32Array(0);
  private maxSpeed = 0;
  /** Empty in most arenas, which then pay nothing. */
  private fragile = new Uint32Array(0);
  private readonly tearsAt: Float32Array;
  /** Torn since the last reset, so a reset can mend them. */
  private readonly lost: number[] = [];
  private readonly lostCell: number[] = [];
  private readonly hold: Uint8Array;
  private version = 0;

  private readonly origin: number;
  private kernelIndex: number[] = [];
  private kernelWeight: number[] = [];

  constructor(layout: ArenaLayout, dt: number, palette: readonly Material[] = MATERIALS) {
    const count = layout.size * layout.size;
    if (layout.cells.length !== count || layout.materials.length !== count) {
      throw new Error('layout arrays do not match its size');
    }
    if (!(dt > 0)) throw new Error(`timestep must be positive, got ${dt}`);

    this.size = layout.size;
    this.spacing = layout.spacing;
    this.dt = dt;
    this.palette = palette;
    this.origin = (layout.size - 1) / 2;

    this.cells = layout.cells.slice();
    this.materials = layout.materials.slice();
    this.height = new Float32Array(count);
    this.velocity = new Float32Array(count);
    this.previousHeight = new Float32Array(count);
    this.speedSq = new Float32Array(count);
    this.drag = new Float32Array(count);
    this.invDensity = new Float32Array(count);
    this.linked = new Uint8Array(count);
    this.push = new Float32Array(count);
    this.tearsAt = new Float32Array(count);
    this.hold = new Uint8Array(count);

    this.refresh();
  }

  /** Must stay below `COURANT_LIMIT`. */
  get courant(): number {
    return (this.maxSpeed * this.dt) / this.spacing;
  }

  /** Fastest wave speed this grid and timestep can carry without blowing up. */
  get speedLimit(): number {
    return (COURANT_LIMIT * this.spacing) / this.dt;
  }

  get freeCount(): number {
    return this.free.length;
  }

  /** Goes up whenever the layout is rebuilt, so a view can tell. */
  get layoutVersion(): number {
    return this.version;
  }

  /** Rebuilds what is derived from `cells` and `materials`. Call after editing either. */
  refresh(): void {
    const { size, cells, materials, palette } = this;
    const last = size - 1;

    // The stencil reads all four neighbours without bounds checks, so the
    // outermost ring of the grid has to stay empty.
    for (let k = 0; k < size; k++) {
      if (
        cells[k] !== CELL_VOID ||
        cells[last * size + k] !== CELL_VOID ||
        cells[k * size] !== CELL_VOID ||
        cells[k * size + last] !== CELL_VOID
      ) {
        throw new Error('the outer ring of the grid must be void');
      }
    }

    const free: number[] = [];
    const fragile: number[] = [];
    this.maxSpeed = 0;

    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      this.linked[i] = cell === CELL_VOID ? 0 : 1;

      if (cell !== CELL_FREE) {
        this.height[i] = 0;
        this.velocity[i] = 0;
        this.push[i] = 0;
        this.speedSq[i] = 0;
        this.drag[i] = 1;
        this.invDensity[i] = 0;
        continue;
      }

      const material = palette[materials[i]];
      if (!material) throw new Error(`node ${i} uses unknown material ${materials[i]}`);

      free.push(i);
      if (material.tearsAt !== undefined) {
        fragile.push(i);
        this.tearsAt[i] = material.tearsAt;
      }
      this.speedSq[i] = material.speed * material.speed;
      // Drag is applied implicitly, so heavy damping can never flip the sign of the velocity.
      this.drag[i] = 1 / (1 + material.damping * this.dt);
      this.invDensity[i] = 1 / densityOf(material);
      this.maxSpeed = Math.max(this.maxSpeed, material.speed);
    }

    this.free = Uint32Array.from(free);
    this.fragile = Uint32Array.from(fragile);
    this.version++;

    if (this.courant > COURANT_LIMIT) {
      throw new Error(
        `wave speed ${this.maxSpeed} m/s is unstable on this grid ` +
          `(limit ${this.speedLimit.toFixed(2)} m/s at dt=${this.dt.toFixed(5)}s)`,
      );
    }
  }

  step(): void {
    const { height, velocity, linked, speedSq, drag, push, free, size, dt } = this;
    const k = dt / (this.spacing * this.spacing);
    this.previousHeight.set(height);
    this.torn.length = 0;

    // Velocity first, from the old heights, then heights from the new
    // velocity. Doing it in this order is what keeps the energy bounded.
    for (let n = 0; n < free.length; n++) {
      const i = free[n];
      const h = height[i];
      const laplacian =
        linked[i - 1] * (height[i - 1] - h) +
        linked[i + 1] * (height[i + 1] - h) +
        linked[i - size] * (height[i - size] - h) +
        linked[i + size] * (height[i + size] - h);

      velocity[i] = (velocity[i] + speedSq[i] * laplacian * k + push[i] * dt) * drag[i];
    }

    for (let n = 0; n < free.length; n++) {
      const i = free[n];
      height[i] += velocity[i] * dt;
    }

    push.fill(0);
    if (this.fragile.length > 0) this.tear();
  }

  /** Flat again, with everything torn since the last reset mended. */
  reset(): void {
    this.previousHeight.fill(0);
    this.height.fill(0);
    this.velocity.fill(0);
    this.push.fill(0);
    this.torn.length = 0;

    if (this.lost.length > 0) {
      this.lost.forEach((i, n) => (this.cells[i] = this.lostCell[n]));
      this.lost.length = 0;
      this.lostCell.length = 0;
      this.refresh();
    }
  }

  /**
   * Instant impulse in N*s (positive up) over a circular footprint. All of it ends up in
   * the membrane. Returns false if the footprint touched no free membrane.
   */
  applyImpulse(x: number, z: number, impulse: number, radius: number): boolean {
    const count = this.gatherFootprint(x, z, radius);
    const perArea = impulse / (this.spacing * this.spacing);
    for (let n = 0; n < count; n++) {
      const i = this.kernelIndex[n];
      this.velocity[i] += perArea * this.kernelWeight[n] * this.invDensity[i];
    }
    return count > 0;
  }

  /** Force in N (positive up) for the next step only. Returns false on a miss. */
  applyForce(x: number, z: number, force: number, radius: number): boolean {
    const count = this.gatherFootprint(x, z, radius);
    const perArea = force / (this.spacing * this.spacing);
    for (let n = 0; n < count; n++) {
      const i = this.kernelIndex[n];
      this.push[i] += perArea * this.kernelWeight[n] * this.invDensity[i];
    }
    return count > 0;
  }

  /** Height, vertical speed and slope at a world position. Missing nodes are left out. */
  sample(x: number, z: number, out: SurfaceSample): SurfaceSample {
    const { size, linked, height, velocity } = this;
    const gx = x / this.spacing + this.origin;
    const gz = z / this.spacing + this.origin;
    const x0 = Math.floor(gx);
    const z0 = Math.floor(gz);

    out.cell = CELL_VOID;
    out.height = out.velocity = out.slopeX = out.slopeZ = 0;
    if (x0 < 0 || z0 < 0 || x0 >= size - 1 || z0 >= size - 1) return out;

    const fx = gx - x0;
    const fz = gz - z0;
    const i00 = z0 * size + x0;
    const i10 = i00 + 1;
    const i01 = i00 + size;
    const i11 = i01 + 1;

    // The membrane reaches half a cell past its last node and no further.
    const nearest = (fz < 0.5 ? i00 : i01) + (fx < 0.5 ? 0 : 1);
    if (!linked[nearest]) return out;
    out.cell = this.cells[nearest];

    const w00 = (1 - fx) * (1 - fz) * linked[i00];
    const w10 = fx * (1 - fz) * linked[i10];
    const w01 = (1 - fx) * fz * linked[i01];
    const w11 = fx * fz * linked[i11];
    const norm = 1 / (w00 + w10 + w01 + w11);
    out.height =
      (w00 * height[i00] + w10 * height[i10] + w01 * height[i01] + w11 * height[i11]) * norm;
    out.velocity =
      (w00 * velocity[i00] + w10 * velocity[i10] + w01 * velocity[i01] + w11 * velocity[i11]) *
      norm;
    out.slopeX =
      (w00 * this.nodeSlope(i00, 1) +
        w10 * this.nodeSlope(i10, 1) +
        w01 * this.nodeSlope(i01, 1) +
        w11 * this.nodeSlope(i11, 1)) *
      norm;
    out.slopeZ =
      (w00 * this.nodeSlope(i00, size) +
        w10 * this.nodeSlope(i10, size) +
        w01 * this.nodeSlope(i01, size) +
        w11 * this.nodeSlope(i11, size)) *
      norm;
    return out;
  }

  /**
   * Energy in joules. Velocity is stored half a step behind height, so the stretch term
   * pairs each height difference with the one a step earlier. Measured that way, an
   * undamped membrane's energy is exactly constant.
   */
  energy(): MembraneEnergy {
    const { size, linked, height, velocity, invDensity, free, dt } = this;

    let stretch = 0;
    for (let i = 0; i < linked.length - size; i++) {
      if (!linked[i]) continue;
      if (linked[i + 1]) {
        const d = height[i + 1] - height[i];
        stretch += d * (d - (velocity[i + 1] - velocity[i]) * dt);
      }
      if (linked[i + size]) {
        const d = height[i + size] - height[i];
        stretch += d * (d - (velocity[i + size] - velocity[i]) * dt);
      }
    }

    let motion = 0;
    for (let n = 0; n < free.length; n++) {
      const i = free[n];
      motion += (velocity[i] * velocity[i]) / invDensity[i];
    }

    const potential = 0.5 * TENSION * stretch;
    const kinetic = 0.5 * motion * this.spacing * this.spacing;
    return { kinetic, potential, total: kinetic + potential };
  }

  /** kg*m/s */
  momentum(): number {
    const { velocity, invDensity, free } = this;
    let sum = 0;
    for (let n = 0; n < free.length; n++) {
      const i = free[n];
      sum += velocity[i] / invDensity[i];
    }
    return sum * this.spacing * this.spacing;
  }

  peakHeight(): number {
    let peak = 0;
    for (let n = 0; n < this.free.length; n++) {
      const h = Math.abs(this.height[this.free[n]]);
      if (h > peak) peak = h;
    }
    return peak;
  }

  /** All are judged on the same heights before any is removed, so grid order does not matter. */
  private tear(): void {
    const { height, linked, fragile, tearsAt, size, torn } = this;

    for (let n = 0; n < fragile.length; n++) {
      const i = fragile[n];
      const h = height[i];
      const stretch = Math.max(
        linked[i - 1] * Math.abs(height[i - 1] - h),
        linked[i + 1] * Math.abs(height[i + 1] - h),
        linked[i - size] * Math.abs(height[i - size] - h),
        linked[i + size] * Math.abs(height[i + size] - h),
      );
      if (stretch > tearsAt[i]) torn.push(i);
    }
    if (torn.length === 0) return;

    for (const i of torn) this.cells[i] = CELL_VOID;
    this.dropShards();
    for (const i of torn) this.forget(i, CELL_FREE);
    this.refresh();
  }

  /**
   * Knocks out everything within `radius` of a point, floor and rim alike. The nodes are
   * added to `torn`, and `reset()` puts them back.
   *
   * @returns how many nodes went
   */
  breach(x: number, z: number, radius: number): number {
    const { cells, size, torn } = this;
    const gx = x / this.spacing + this.origin;
    const gz = z / this.spacing + this.origin;
    const r = radius / this.spacing;
    const before = torn.length;

    for (let nz = Math.max(1, Math.ceil(gz - r)); nz <= Math.min(size - 2, gz + r); nz++) {
      for (let nx = Math.max(1, Math.ceil(gx - r)); nx <= Math.min(size - 2, gx + r); nx++) {
        const i = nz * size + nx;
        if (cells[i] === CELL_VOID || (nx - gx) ** 2 + (nz - gz) ** 2 > r * r) continue;
        this.forget(i, cells[i]);
        cells[i] = CELL_VOID;
        torn.push(i);
      }
    }
    const gone = torn.length - before;
    if (gone === 0) return 0;

    const shards = torn.length;
    if (this.fragile.length > 0) this.dropShards();
    for (let n = shards; n < torn.length; n++) this.forget(torn[n], CELL_FREE);
    this.refresh();
    return torn.length - before;
  }

  /** Remembers what a node was before it went, so `reset()` can mend it. */
  private forget(i: number, cell: number): void {
    this.previousHeight[i] = 0;
    this.lost.push(i);
    this.lostCell.push(cell);
  }

  /**
   * Also tears glass that a tear has cut off from every anchor. Nothing would pull such a
   * shard back, so it would sink out of sight for good.
   */
  private dropShards(): void {
    const { cells, fragile, hold, size, torn } = this;
    const LOOSE = 1;
    const HELD = 2;

    hold.fill(0);
    for (let n = 0; n < fragile.length; n++) {
      if (cells[fragile[n]] === CELL_FREE) hold[fragile[n]] = LOOSE;
    }

    const reached: number[] = [];
    const reach = (i: number): void => {
      if (hold[i] !== LOOSE) return;
      hold[i] = HELD;
      reached.push(i);
    };
    const spread = (i: number): void => {
      reach(i - 1);
      reach(i + 1);
      reach(i - size);
      reach(i + size);
    };

    let anchors = 0;
    for (let i = 0; i < cells.length; i++) {
      if (cells[i] === CELL_VOID || hold[i] !== 0) continue;
      anchors++;
      spread(i);
    }
    if (anchors === 0) return;
    while (reached.length > 0) spread(reached.pop()!);

    for (let n = 0; n < fragile.length; n++) {
      const i = fragile[n];
      if (hold[i] !== LOOSE) continue;
      cells[i] = CELL_VOID;
      torn.push(i);
    }
  }

  /** Central-difference slope at a node. A missing neighbour is treated as level with the node. */
  private nodeSlope(i: number, stride: number): number {
    if (!this.linked[i]) return 0;
    const here = this.height[i];
    const before = this.linked[i - stride] ? this.height[i - stride] : here;
    const after = this.linked[i + stride] ? this.height[i + stride] : here;
    return (after - before) / (2 * this.spacing);
  }

  /** Shares a circular footprint among the free nodes under it. Returns how many. */
  private gatherFootprint(x: number, z: number, radius: number): number {
    const { size, cells } = this;
    const gx = x / this.spacing + this.origin;
    const gz = z / this.spacing + this.origin;
    // Never let the footprint shrink below one node, or small bodies could slip between them.
    const r = Math.max(radius / this.spacing, 0.75);

    const xMin = Math.max(1, Math.ceil(gx - r));
    const xMax = Math.min(size - 2, Math.floor(gx + r));
    const zMin = Math.max(1, Math.ceil(gz - r));
    const zMax = Math.min(size - 2, Math.floor(gz + r));

    let count = 0;
    let sum = 0;
    for (let nz = zMin; nz <= zMax; nz++) {
      for (let nx = xMin; nx <= xMax; nx++) {
        const i = nz * size + nx;
        if (cells[i] !== CELL_FREE) continue;
        const dx = nx - gx;
        const dz = nz - gz;
        const q = (dx * dx + dz * dz) / (r * r);
        if (q >= 1) continue;
        const weight = (1 - q) * (1 - q);
        this.kernelIndex[count] = i;
        this.kernelWeight[count] = weight;
        sum += weight;
        count++;
      }
    }

    for (let n = 0; n < count; n++) this.kernelWeight[n] /= sum;
    return count;
  }
}
