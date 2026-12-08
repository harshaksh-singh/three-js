import * as THREE from 'three';
import type { Ball } from '../sim/ball';
import type { EnemyKind } from '../sim/enemy';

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
const BAND_STAGGERED = new THREE.Color(1.6, 0.08, 0.12);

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

  /**
   * Shows what the ball is doing: bands heat up as a stomp charges, whiten
   * while anchored and go dark red while a ram has knocked it loose.
   */
  show(charge: number, anchored: boolean, staggered: boolean): void {
    const color = this.bandMaterial.color;
    color.copy(anchored ? BAND_ANCHORED : BAND_REST).lerp(BAND_CHARGED, charge);
    if (staggered) color.copy(BAND_STAGGERED);
    // An anchored ball looks squat, as if pressed into the floor.
    const squash = anchored ? 0.9 : 1 - 0.12 * charge;
    this.object.scale.set(1 / Math.sqrt(squash), squash, 1 / Math.sqrt(squash));
  }
}

const EDGE_STRAINED = new THREE.Color(3.2, 2.2, 1.0);
const EDGE_WARNING = new THREE.Color(3.4, 3.4, 3.4);
const EDGE_EXPOSED = new THREE.Color(2.6, 1.5, 0.25);

const LOOKS: Record<EnemyKind, { calm: THREE.Color; body: number }> = {
  roller: { calm: new THREE.Color(1.3, 0.16, 0.42), body: 0x1c060e },
  hopper: { calm: new THREE.Color(0.45, 1.5, 0.3), body: 0x0b1a08 },
};

export interface EnemyLook {
  /** How close it is to breaking: 0 at rest, 1 at its limit. */
  strain: number;
  /** True while it is winding up a ram. */
  warning: boolean;
  /** True while it could be broken but cannot dodge. */
  exposed: boolean;
  /** Seconds, for flashing. */
  time: number;
}

/**
 * An enemy: a dark faceted lump with lit edges. The edges carry everything
 * the player needs to read: its kind by colour, a white flash before a ram,
 * amber while it is exposed, and a flare as the floor loads it.
 */
export class EnemyView extends BallView {
  private readonly edgeMaterial: THREE.LineBasicMaterial;
  private readonly calm: THREE.Color;

  constructor(kind: EnemyKind, radius: number) {
    super(radius);
    const look = LOOKS[kind];
    this.calm = look.calm;
    this.edgeMaterial = new THREE.LineBasicMaterial({ color: look.calm.clone() });

    // Rollers are round-ish, Hoppers are sharp, so they differ in outline as well as colour.
    const shape =
      kind === 'hopper'
        ? new THREE.OctahedronGeometry(radius * 1.15, 0)
        : new THREE.IcosahedronGeometry(radius, 0);
    const body = new THREE.Mesh(
      shape,
      new THREE.MeshStandardMaterial({
        color: look.body,
        metalness: 0.4,
        roughness: 0.55,
        flatShading: true,
      }),
    );
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(shape), this.edgeMaterial);
    edges.scale.setScalar(1.01);
    this.shell.add(body, edges);
  }

  show(look: EnemyLook): void {
    const color = this.edgeMaterial.color;
    color.copy(look.exposed ? EDGE_EXPOSED : this.calm);
    color.lerp(EDGE_STRAINED, Math.min(Math.max(look.strain, 0), 1));
    if (look.warning) {
      // Flash faster than anything else on screen: this is the cue to move.
      color.lerp(EDGE_WARNING, 0.5 + 0.5 * Math.sin(look.time * 40));
      this.object.scale.setScalar(1.15);
    } else {
      this.object.scale.setScalar(1);
    }
  }

  dispose(): void {
    this.edgeMaterial.dispose();
  }
}
