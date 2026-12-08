import * as THREE from 'three';
import type { Ball } from '../sim/ball';

const RIGHT = new THREE.Vector3(1, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);

/**
 * Draws one ball. The simulation does not spin balls, so the view rolls them
 * itself from how far they have travelled; it looks right and changes nothing.
 */
export class BallView {
  readonly object = new THREE.Group();
  /** The part that rolls. Add meshes here. */
  protected readonly shell = new THREE.Group();

  private readonly axis = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();

  constructor(protected readonly radius: number) {
    this.object.add(this.shell);
  }

  update(ball: Ball, dt: number): void {
    this.object.position.set(ball.x, ball.y, ball.z);

    const speed = Math.hypot(ball.vx, ball.vz);
    if (speed > 1e-3) {
      // Rolling without slipping: the axis is level and square to the direction of travel.
      this.axis.set(ball.vz, 0, -ball.vx).divideScalar(speed);
      this.turn.setFromAxisAngle(this.axis, (speed * dt) / this.radius);
      this.shell.quaternion.premultiply(this.turn);
    }
  }
}

const BAND_REST = new THREE.Color(0.08, 0.62, 1.05);
const BAND_CHARGED = new THREE.Color(2.4, 1.25, 0.3);
const BAND_ANCHORED = new THREE.Color(1.5, 1.7, 2.0);

/** The Weight: a dark metal ball wrapped in three lit bands that show it rolling. */
export class PlayerView extends BallView {
  private readonly bandMaterial = new THREE.MeshBasicMaterial({ color: BAND_REST.clone() });

  constructor(radius: number) {
    super(radius);

    const core = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 40, 24),
      new THREE.MeshStandardMaterial({ color: 0x0c1322, metalness: 0.75, roughness: 0.32 }),
    );
    this.shell.add(core);

    // Three rings at right angles: one as built, one tipped about X, one about Y.
    const band = new THREE.TorusGeometry(radius * 1.004, radius * 0.045, 8, 64);
    for (const tip of [null, RIGHT, UP]) {
      const ring = new THREE.Mesh(band, this.bandMaterial);
      if (tip) ring.quaternion.setFromAxisAngle(tip, Math.PI / 2);
      this.shell.add(ring);
    }
  }

  /** Shows what the ball is doing: bands heat up as a stomp charges and whiten while anchored. */
  show(charge: number, anchored: boolean): void {
    const color = this.bandMaterial.color;
    color.copy(anchored ? BAND_ANCHORED : BAND_REST).lerp(BAND_CHARGED, charge);
    // An anchored ball looks squat, as if pressed into the floor.
    const squash = anchored ? 0.9 : 1 - 0.12 * charge;
    this.object.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
  }
}

const EDGE_CALM = new THREE.Color(1.3, 0.16, 0.42);
const EDGE_STRAINED = new THREE.Color(3.2, 2.2, 1.0);

/** A Roller: a dark faceted lump with lit edges that flare as the floor loads it. */
export class RollerView extends BallView {
  private readonly edgeMaterial = new THREE.LineBasicMaterial({ color: EDGE_CALM.clone() });

  constructor(radius: number) {
    super(radius);

    const shape = new THREE.IcosahedronGeometry(radius, 0);
    const body = new THREE.Mesh(
      shape,
      new THREE.MeshStandardMaterial({
        color: 0x1c060e,
        metalness: 0.4,
        roughness: 0.55,
        flatShading: true,
      }),
    );
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(shape), this.edgeMaterial);
    edges.scale.setScalar(1.01);
    this.shell.add(body, edges);
  }

  /**
   * @param strain how close the Roller is to breaking: 0 at rest, 1 at its limit
   */
  show(strain: number): void {
    this.edgeMaterial.color.copy(EDGE_CALM).lerp(EDGE_STRAINED, Math.min(Math.max(strain, 0), 1));
  }

  dispose(): void {
    this.edgeMaterial.dispose();
  }
}
