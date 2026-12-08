import * as THREE from 'three';
import { CELL_PINNED, CELL_VOID } from '../sim/layout';
import { GEL } from '../sim/materials';
import type { Membrane } from '../sim/membrane';
import fragmentShader from './shaders/membrane.frag.glsl?raw';
import vertexShader from './shaders/membrane.vert.glsl?raw';

/** How far from an edge, in cells, the stored distance keeps counting. */
const EDGE_REACH = 3;
/** Most shadows drawn at once. Must match the array size in the fragment shader. */
const MAX_BLOBS = 16;

/**
 * Draws a membrane. The mesh has exactly one vertex per solver node and reads
 * its height from a texture that is refilled from the solver every frame, so
 * the picture and the physics cannot drift apart.
 */
export class MembraneView {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;

  private readonly fieldData: Float32Array;
  private readonly fieldTexture: THREE.DataTexture;
  private readonly regionData: Uint8Array;
  private readonly regionTexture: THREE.DataTexture;
  private readonly blobs = Array.from({ length: MAX_BLOBS }, () => new THREE.Vector4());

  constructor(private readonly membrane: Membrane) {
    const { size, spacing } = membrane;

    this.fieldData = new Float32Array(size * size * 2);
    this.fieldTexture = new THREE.DataTexture(
      this.fieldData,
      size,
      size,
      THREE.RGFormat,
      THREE.FloatType,
    );
    // Vertices line up with texels one to one, so no filtering is wanted or needed.
    this.fieldTexture.minFilter = THREE.NearestFilter;
    this.fieldTexture.magFilter = THREE.NearestFilter;

    // Region outlines are stored as distances, not on/off flags, so that
    // smoothing between texels gives clean curves and not staircases.
    this.regionData = new Uint8Array(size * size * 4);
    this.regionTexture = new THREE.DataTexture(this.regionData, size, size, THREE.RGBAFormat);
    this.regionTexture.minFilter = THREE.LinearFilter;
    this.regionTexture.magFilter = THREE.LinearFilter;

    const material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader,
      fragmentShader,
      side: THREE.DoubleSide,
      uniforms: {
        uField: { value: this.fieldTexture },
        uRegions: { value: this.regionTexture },
        uSpacing: { value: spacing },
        uNodes: { value: size },
        uReach: { value: EDGE_REACH },
        uTime: { value: 0 },
        uReticle: { value: new THREE.Vector4() },
        uBlobs: { value: this.blobs },
        uBlobCount: { value: 0 },
      },
    });

    this.mesh = new THREE.Mesh(buildGrid(size, spacing), material);
    // The vertex shader moves vertices out of the flat bounding box, so culling would be wrong.
    this.mesh.frustumCulled = false;

    this.refreshRegions();
    this.sync(0);
  }

  /**
   * Copies the solver state to the GPU. Call once per rendered frame.
   *
   * @param blend how far to draw the surface between its previous step and its latest, 0 to 1
   */
  sync(time: number, blend = 1): void {
    const { height, previousHeight, velocity } = this.membrane;
    const data = this.fieldData;
    for (let i = 0, o = 0; i < height.length; i++, o += 2) {
      const before = previousHeight[i];
      data[o] = before + (height[i] - before) * blend;
      data[o + 1] = velocity[i];
    }
    this.fieldTexture.needsUpdate = true;
    this.mesh.material.uniforms.uTime.value = time;
  }

  /** Re-reads which nodes are membrane, gel or pinned. Call after the layout changes. */
  refreshRegions(): void {
    const { size, cells, materials } = this.membrane;
    const data = this.regionData;
    data.fill(255);
    writeEdgeDistance(size, (i) => cells[i] !== CELL_VOID, data, 0);
    writeEdgeDistance(size, (i) => cells[i] !== CELL_VOID && materials[i] === GEL, data, 1);
    writeEdgeDistance(size, (i) => cells[i] === CELL_PINNED, data, 2);
    this.regionTexture.needsUpdate = true;
  }

  /** Shows the aiming ring on the surface. `charge` runs from 0 to 1. */
  showReticle(x: number, z: number, radius: number, charge: number): void {
    this.mesh.material.uniforms.uReticle.value.set(x, z, radius, charge);
  }

  hideReticle(): void {
    this.mesh.material.uniforms.uReticle.value.set(0, 0, 0, 0);
  }

  /** Forgets last frame's shadows. Call before adding this frame's. */
  clearShadows(): void {
    this.mesh.material.uniforms.uBlobCount.value = 0;
  }

  /**
   * Draws a soft shadow under something. It widens and fades as the thing
   * rises, which is the main cue for how high a ball is.
   *
   * @param height distance between the thing and the surface below it
   */
  addShadow(x: number, z: number, radius: number, height: number): void {
    const uniforms = this.mesh.material.uniforms;
    const count = uniforms.uBlobCount.value as number;
    if (count >= MAX_BLOBS) return;
    this.blobs[count].set(x, z, radius, Math.max(height, 0));
    uniforms.uBlobCount.value = count + 1;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.fieldTexture.dispose();
    this.regionTexture.dispose();
  }
}

/**
 * For every node, measures how far it is from the edge of a region: positive
 * inside, negative outside, in cells, cut off at `EDGE_REACH`. The result is
 * packed into one byte per node (128 is the edge) in the given colour channel.
 */
function writeEdgeDistance(
  size: number,
  inside: (index: number) => boolean,
  out: Uint8Array,
  channel: number,
): void {
  const member = new Uint8Array(size * size);
  for (let i = 0; i < member.length; i++) member[i] = inside(i) ? 1 : 0;

  let distances = new Float32Array(size * size);
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const own = member[z * size + x];
      let nearest = EDGE_REACH + 0.5;

      // Look for the closest node on the other side of the edge.
      for (let dz = -EDGE_REACH; dz <= EDGE_REACH; dz++) {
        const nz = z + dz;
        if (nz < 0 || nz >= size) continue;
        for (let dx = -EDGE_REACH; dx <= EDGE_REACH; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= size || member[nz * size + nx] === own) continue;
          nearest = Math.min(nearest, Math.hypot(dx, dz));
        }
      }

      // The edge runs halfway between a node and its nearest opposite.
      distances[z * size + x] = Math.min(nearest - 0.5, EDGE_REACH) * (own ? 1 : -1);
    }
  }

  // Distances measured node to node come in steps, which would show up as a
  // staircase along curved edges. Two rounds of blurring round them off.
  let scratch = new Float32Array(size * size);
  for (let round = 0; round < 2; round++) {
    for (let z = 0; z < size; z++) {
      const up = Math.max(z - 1, 0) * size;
      const row = z * size;
      const down = Math.min(z + 1, size - 1) * size;
      for (let x = 0; x < size; x++) {
        const l = Math.max(x - 1, 0);
        const r = Math.min(x + 1, size - 1);
        scratch[row + x] =
          (distances[up + l] + distances[up + r] + distances[down + l] + distances[down + r]) / 16 +
          (distances[up + x] + distances[down + x] + distances[row + l] + distances[row + r]) / 8 +
          distances[row + x] / 4;
      }
    }
    [distances, scratch] = [scratch, distances];
  }

  for (let i = 0; i < distances.length; i++) {
    out[i * 4 + channel] = Math.round((distances[i] / (2 * EDGE_REACH) + 0.5) * 255);
  }
}

/** A flat grid in the XZ plane, centred on the origin, with one vertex per node. */
function buildGrid(size: number, spacing: number): THREE.BufferGeometry {
  const positions = new Float32Array(size * size * 3);
  const uvs = new Float32Array(size * size * 2);
  const half = (size - 1) / 2;

  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const i = z * size + x;
      positions[i * 3] = (x - half) * spacing;
      positions[i * 3 + 2] = (z - half) * spacing;
      uvs[i * 2] = x / (size - 1);
      uvs[i * 2 + 1] = z / (size - 1);
    }
  }

  const indices = new Uint32Array((size - 1) * (size - 1) * 6);
  let o = 0;
  for (let z = 0; z < size - 1; z++) {
    for (let x = 0; x < size - 1; x++) {
      const a = z * size + x;
      const b = a + 1;
      const c = a + size;
      const d = c + 1;
      indices[o++] = a;
      indices[o++] = c;
      indices[o++] = b;
      indices[o++] = b;
      indices[o++] = c;
      indices[o++] = d;
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  return geometry;
}
