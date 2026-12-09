import * as THREE from 'three';
import type { Ball } from '../sim/ball';
import type { EnemyKind } from '../sim/enemy';

const RIGHT = new THREE.Vector3(1, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);

/** The simulation does not spin balls, so the view rolls them from how far they travel. */
export class BallView {
  readonly object = new THREE.Group();
  protected readonly shell = new THREE.Group();

  private readonly axis = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();

  constructor(protected readonly radius: number) {
    this.object.add(this.shell);
  }

  /** @param blend how far to draw it between its previous step and its latest, 0 to 1 */
  update(ball: Ball, dt: number, blend = 1): void {
    this.object.position.set(
      ball.previousX + (ball.x - ball.previousX) * blend,
      ball.previousY + (ball.y - ball.previousY) * blend,
      ball.previousZ + (ball.z - ball.previousZ) * blend,
    );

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

  /** Bands heat up as a stomp charges, whiten while anchored, go red while staggered. */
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
const EDGE_DYING = new THREE.Color(2.6, 0.1, 0.1);

type Shape = 'icosahedron' | 'octahedron' | 'dodecahedron';

// They differ in outline as well as colour, so they can be told apart at a glance.
const LOOKS: Record<EnemyKind, { calm: THREE.Color; body: number; shape: Shape; rings: number }> = {
  roller: {
    calm: new THREE.Color(1.3, 0.16, 0.42),
    body: 0x1c060e,
    shape: 'icosahedron',
    rings: 0,
  },
  hopper: { calm: new THREE.Color(0.45, 1.5, 0.3), body: 0x0b1a08, shape: 'octahedron', rings: 0 },
  brute: {
    calm: new THREE.Color(1.7, 0.75, 0.12),
    body: 0x1c1004,
    shape: 'dodecahedron',
    rings: 0,
  },
  splitter: {
    calm: new THREE.Color(0.2, 1.5, 1.4),
    body: 0x061a1a,
    shape: 'dodecahedron',
    rings: 0,
  },
  mite: { calm: new THREE.Color(0.2, 1.5, 1.4), body: 0x061a1a, shape: 'octahedron', rings: 0 },
  warden: { calm: new THREE.Color(0.9, 1.4, 2.2), body: 0x0a1020, shape: 'icosahedron', rings: 1 },
  tyrant: { calm: new THREE.Color(1.5, 0.45, 2.4), body: 0x160824, shape: 'octahedron', rings: 2 },
};

function buildShape(shape: Shape, radius: number): THREE.BufferGeometry {
  switch (shape) {
    case 'octahedron':
      return new THREE.OctahedronGeometry(radius * 1.15, 0);
    case 'dodecahedron':
      return new THREE.DodecahedronGeometry(radius, 0);
    default:
      return new THREE.IcosahedronGeometry(radius, 0);
  }
}

export interface EnemyLook {
  /** 0 at rest, 1 at its limit. */
  strain: number;
  /** Share of its plates left. */
  health: number;
  warning: boolean;
  /** It could be hit but cannot dodge. */
  exposed: boolean;
  hit: boolean;
  /** Seconds, for flashing. */
  time: number;
}

/**
 * The lit edges carry what the player needs to read: kind by colour, a white flash before
 * a ram, amber while exposed, red as plates go, and a flare as the floor loads it.
 */
export class EnemyView extends BallView {
  private readonly edgeMaterial: THREE.LineBasicMaterial;
  private readonly calm: THREE.Color;
  private readonly halo = new THREE.Group();

  constructor(kind: EnemyKind, radius: number) {
    super(radius);
    const look = LOOKS[kind];
    this.calm = look.calm;
    this.edgeMaterial = new THREE.LineBasicMaterial({ color: look.calm.clone() });

    const shape = buildShape(look.shape, radius);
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

    // Bosses wear rings that stay level while the body rolls inside them.
    for (let n = 0; n < look.rings; n++) {
      const ring = new THREE.LineLoop(
        new THREE.EdgesGeometry(new THREE.CircleGeometry(radius * (1.45 + 0.3 * n), 40)),
        this.edgeMaterial,
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = radius * (0.25 - 0.5 * n);
      this.halo.add(ring);
    }
    this.object.add(this.halo);
  }

  show(look: EnemyLook): void {
    const color = this.edgeMaterial.color;
    color.copy(look.exposed ? EDGE_EXPOSED : this.calm);
    color.lerp(EDGE_DYING, (1 - look.health) * 0.7);
    color.lerp(EDGE_STRAINED, Math.min(Math.max(look.strain, 0), 1));

    let scale = 1;
    if (look.warning) {
      // Flash faster than anything else on screen: this is the cue to move.
      color.lerp(EDGE_WARNING, 0.5 + 0.5 * Math.sin(look.time * 40));
      scale = 1.15;
    } else if (look.hit) {
      color.lerp(EDGE_WARNING, 0.5 + 0.5 * Math.sin(look.time * 25));
      scale = 0.9;
    }
    this.object.scale.setScalar(scale);
    this.halo.rotation.y = look.time * 0.8;
  }

  dispose(): void {
    this.edgeMaterial.dispose();
  }
}
