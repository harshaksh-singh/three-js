import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

const BACKGROUND = 0x01020a;

export class Stage {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;

  private readonly controls: OrbitControls;
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private scale = 1;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;

    this.scene.background = new THREE.Color(BACKGROUND);

    // The membrane shades itself; these lights are for the balls on it.
    const key = new THREE.DirectionalLight(0xcfe9ff, 2.6);
    key.position.set(11, 10, 8);
    this.scene.add(key, new THREE.HemisphereLight(0x5f9dff, 0x04050a, 1.1));

    this.camera = new THREE.PerspectiveCamera(40, 1, 0.5, 600);
    this.camera.position.set(0, 23, 21);

    // The left button belongs to the game; the camera gets the other two.
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.mouseButtons = {
      LEFT: null,
      MIDDLE: THREE.MOUSE.DOLLY,
      RIGHT: THREE.MOUSE.ROTATE,
    };
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 12;
    this.controls.maxDistance = 70;
    this.controls.minPolarAngle = 0.15;
    this.controls.maxPolarAngle = 1.35;
    this.controls.target.set(0, -1, 0);
    canvas.addEventListener('contextmenu', (event) => event.preventDefault());

    // Render to a multisampled float target so bright lines can bloom without banding.
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.6, 0.5, 0.7);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  /** Renders at a share of full resolution, trading sharpness for speed. */
  setScale(scale: number): void {
    if (scale === this.scale) return;
    this.scale = scale;
    this.resize();
  }

  resize(): void {
    const width = this.canvas.clientWidth || window.innerWidth;
    const height = this.canvas.clientHeight || window.innerHeight;
    // Above 1.5 device pixels per CSS pixel the extra sharpness is hard to see and costs a lot.
    const pixelRatio = Math.min(window.devicePixelRatio, 1.5) * this.scale;

    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(width, height);
  }

  /** Pulls the camera back far enough to take in an arena reaching this far from its centre. */
  frameArena(reach: number): void {
    const scale = reach / 13;
    this.controls.target.set(0, -1, 0);
    this.camera.position.set(0, 23 * scale, 21 * scale);
  }

  /** Follows only part of the way, so the whole membrane stays in view. */
  follow(x: number, z: number, dt: number): void {
    const ease = 1 - Math.exp(-dt * 2.5);
    const dx = (x * 0.4 - this.controls.target.x) * ease;
    const dz = (z * 0.4 - this.controls.target.z) * ease;
    this.controls.target.x += dx;
    this.controls.target.z += dz;
    this.camera.position.x += dx;
    this.camera.position.z += dz;
  }

  /** Unit vector along the ground in the direction the camera looks. */
  heading(out: { x: number; z: number }): void {
    const x = this.controls.target.x - this.camera.position.x;
    const z = this.controls.target.z - this.camera.position.z;
    const length = Math.hypot(x, z) || 1;
    out.x = x / length;
    out.z = z / length;
  }

  render(): void {
    this.controls.update();
    this.composer.render();
  }
}
