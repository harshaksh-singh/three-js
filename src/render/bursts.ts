import * as THREE from 'three';

const LIFETIME = 0.4;

interface Burst {
  mesh: THREE.LineSegments<THREE.EdgesGeometry, THREE.LineBasicMaterial>;
  age: number;
  size: number;
}

/**
 * The flash left behind when something breaks: its outline, thrown outwards
 * and fading. Purely for show; by the time one plays, the thing is already
 * gone from the simulation.
 */
export class Bursts {
  readonly object = new THREE.Group();
  private readonly live: Burst[] = [];
  private readonly shape: THREE.EdgesGeometry;

  constructor(radius: number) {
    this.shape = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(radius, 1));
  }

  /** @param size how big the thing that broke was, relative to a Roller */
  spawn(x: number, y: number, z: number, size = 1): void {
    const material = new THREE.LineBasicMaterial({
      color: new THREE.Color(3.2, 2.0, 0.9),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const mesh = new THREE.LineSegments(this.shape, material);
    mesh.position.set(x, y, z);
    this.object.add(mesh);
    this.live.push({ mesh, age: 0, size });
  }

  update(dt: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const burst = this.live[i];
      burst.age += dt;
      const t = burst.age / LIFETIME;
      if (t >= 1) {
        this.object.remove(burst.mesh);
        burst.mesh.material.dispose();
        this.live.splice(i, 1);
        continue;
      }
      // Fast at first, then easing out.
      burst.mesh.scale.setScalar(burst.size * (1 + 4 * (1 - (1 - t) * (1 - t))));
      burst.mesh.material.opacity = 1 - t;
    }
  }
}
