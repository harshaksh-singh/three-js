import * as THREE from 'three';
import type { Arc } from '../sim/layout';

/**
 * @param reach how far the arena extends from its centre, metres
 * @param frame the hoop to draw around it, for arenas that are a clamped circle
 */
const RIM = 'rim';

export function createBackdrop(
  reach: number,
  frame?: { radius: number; gaps: readonly Arc[] },
): THREE.Group {
  const group = new THREE.Group();
  group.add(createStars(1400, 260));
  group.add(createAbyssGlow(reach * 5));
  if (frame) group.add(createRimFrame(frame.radius, frame.gaps));
  return group;
}

/** Rebuilds the hoop with different gaps, for when part of the rim has gone or come back. */
export function reframe(backdrop: THREE.Group, radius: number, gaps: readonly Arc[]): void {
  const old = backdrop.getObjectByName(RIM);
  if (old) {
    backdrop.remove(old);
    old.traverse((part) => {
      if (part instanceof THREE.Mesh) part.geometry.dispose();
    });
  }
  backdrop.add(createRimFrame(radius, gaps));
}

function createStars(count: number, distance: number): THREE.Points {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const tint = new THREE.Color();

  for (let i = 0; i < count; i++) {
    // Uniform over a sphere, then pushed out to a thick shell.
    const y = Math.random() * 2 - 1;
    const angle = Math.random() * Math.PI * 2;
    const ring = Math.sqrt(1 - y * y);
    const r = distance * (0.75 + Math.random() * 0.5);
    positions[i * 3] = Math.cos(angle) * ring * r;
    positions[i * 3 + 1] = y * r;
    positions[i * 3 + 2] = Math.sin(angle) * ring * r;

    tint.setHSL(0.55 + Math.random() * 0.12, 0.5, 0.35 + Math.random() * 0.5);
    colors[i * 3] = tint.r;
    colors[i * 3 + 1] = tint.g;
    colors[i * 3 + 2] = tint.b;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const material = new THREE.PointsMaterial({
    size: 1.6,
    sizeAttenuation: false,
    vertexColors: true,
    transparent: true,
    opacity: 0.85,
    depthWrite: false,
  });
  return new THREE.Points(geometry, material);
}

/** A soft pool of light far below, so the void under the membrane has depth. */
function createAbyssGlow(radius: number): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const context = canvas.getContext('2d')!;
  const gradient = context.createRadialGradient(128, 128, 0, 128, 128, 128);
  gradient.addColorStop(0, 'rgba(40, 110, 190, 0.55)');
  gradient.addColorStop(0.35, 'rgba(60, 40, 140, 0.22)');
  gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
  context.fillStyle = gradient;
  context.fillRect(0, 0, 256, 256);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 48), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = -70;
  return mesh;
}

/** Built only where the rim is clamped, so a gap in the rim shows as a gap in the frame. */
function createRimFrame(radius: number, gaps: readonly Arc[]): THREE.Group {
  const frame = new THREE.Group();
  frame.name = RIM;
  const hullMaterial = new THREE.MeshBasicMaterial({ color: 0x0a0e18 });
  const stripMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.1, 0.62, 0.95) });
  const turn = Math.PI * 2;

  // The clamped stretches run from the end of one gap to the start of the next.
  const sorted = [...gaps].sort((a, b) => a.angle - b.angle);
  const spans: { from: number; length: number }[] = [];
  if (sorted.length === 0) {
    spans.push({ from: 0, length: turn });
  } else {
    sorted.forEach((gap, index) => {
      const next = sorted[(index + 1) % sorted.length];
      const from = gap.angle + gap.width / 2;
      const until = next.angle - next.width / 2 + (index === sorted.length - 1 ? turn : 0);
      // Two gaps that run into each other leave nothing between them to draw.
      if (until > from) spans.push({ from, length: until - from });
    });
  }

  for (const span of spans) {
    // The hull overlaps the outer edge of the membrane, the way a drum hoop does.
    const hull = new THREE.Mesh(
      new THREE.TorusGeometry(radius + 0.2, 0.62, 14, 60, span.length),
      hullMaterial,
    );
    const strip = new THREE.Mesh(
      new THREE.TorusGeometry(radius + 0.2, 0.045, 6, 80, span.length),
      stripMaterial,
    );
    // A torus arc starts on +X and sweeps towards +Y; laid flat that sweep
    // has to run towards +Z to match the arena's angles.
    for (const [mesh, height] of [
      [hull, -0.3],
      [strip, 0.33],
    ] as const) {
      mesh.rotation.set(Math.PI / 2, 0, span.from);
      mesh.position.y = height;
      frame.add(mesh);
    }
  }

  const strutGeometry = new THREE.CylinderGeometry(0.12, 0.3, 46, 6);
  const strutMaterial = new THREE.MeshBasicMaterial({ color: 0x070a12 });
  for (const span of spans) {
    for (const along of [0.2, 0.8]) {
      const angle = span.from + span.length * along;
      const strut = new THREE.Mesh(strutGeometry, strutMaterial);
      strut.position.set(Math.cos(angle) * (radius + 0.9), -23.5, Math.sin(angle) * (radius + 0.9));
      frame.add(strut);
    }
  }
  return frame;
}
