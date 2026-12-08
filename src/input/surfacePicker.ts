import * as THREE from 'three';
import { CELL_VOID } from '../sim/layout';
import { createSurfaceSample, type Membrane } from '../sim/membrane';

/** Finds the point on the moving membrane that the mouse is over. */
export class SurfacePicker {
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly sample = createSurfaceSample();

  constructor(
    private readonly camera: THREE.Camera,
    private readonly canvas: HTMLCanvasElement,
    private readonly membrane: Membrane,
  ) {}

  /**
   * @returns true and fills `out` if the cursor is over the membrane.
   */
  pick(clientX: number, clientY: number, out: THREE.Vector3): boolean {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);

    const { origin, direction } = this.raycaster.ray;
    if (direction.y >= -1e-4) return false;

    // Start from the rest plane, then slide along the ray to the height
    // actually found there. A few rounds are plenty for a gently sloped sheet.
    let height = 0;
    for (let round = 0; round < 4; round++) {
      const t = (height - origin.y) / direction.y;
      out.copy(direction).multiplyScalar(t).add(origin);
      this.membrane.sample(out.x, out.z, this.sample);
      height = this.sample.height;
    }
    out.y = height;
    return this.sample.cell !== CELL_VOID;
  }
}
