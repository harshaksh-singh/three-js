import * as THREE from 'three';
import { FixedStepper } from './core/fixedStepper';
import { installDebugApi } from './debugApi';
import { SurfacePicker } from './input/surfacePicker';
import { createBackdrop } from './render/backdrop';
import { FieldInspector } from './render/fieldInspector';
import { MembraneView } from './render/membraneView';
import { Stage } from './render/stage';
import { THE_DRUM } from './sim/arenas';
import { SIM_DT } from './sim/constants';
import { drumLayout } from './sim/layout';
import { createSurfaceSample } from './sim/membrane';
import { Simulation } from './sim/simulation';
import './styles.css';

/** Seconds of holding the button for a full-strength stomp. */
const CHARGE_TIME = 1.1;
const STOMP_IMPULSE = { min: 80, max: 520 };
const STOMP_RADIUS = { min: 1.1, max: 1.9 };

function lerp(range: { min: number; max: number }, t: number): number {
  return range.min + (range.max - range.min) * t;
}

function start(): void {
  const canvas = document.querySelector<HTMLCanvasElement>('#stage')!;
  const hud = document.querySelector<HTMLElement>('#hud')!;

  if (!canvas.getContext('webgl2')) {
    document.body.classList.add('unsupported');
    return;
  }

  const sim = new Simulation(drumLayout(THE_DRUM));
  const stage = new Stage(canvas);
  const view = new MembraneView(sim.membrane);
  stage.scene.add(view.mesh, createBackdrop(THE_DRUM.radius));

  const picker = new SurfacePicker(stage.camera, canvas, sim.membrane);
  const inspector = new FieldInspector(hud, sim.membrane);
  const stepper = new FixedStepper(SIM_DT);
  installDebugApi(sim);

  const pointer = { x: 0, y: 0, inside: false };
  const hit = new THREE.Vector3();
  const probe = createSurfaceSample();
  let chargeStart: number | null = null;
  let paused = false;
  let stepMs = 0;
  let previous = performance.now();

  const chargeNow = (now: number): number =>
    chargeStart === null ? 0 : Math.min((now - chargeStart) / 1000 / CHARGE_TIME, 1);

  canvas.addEventListener('pointermove', (event) => {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.inside = true;
  });
  canvas.addEventListener('pointerleave', () => {
    pointer.inside = false;
    chargeStart = null;
  });
  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.inside = true;
    if (picker.pick(pointer.x, pointer.y, hit)) chargeStart = performance.now();
  });
  window.addEventListener('pointerup', (event) => {
    if (event.button !== 0 || chargeStart === null) return;
    const charge = chargeNow(performance.now());
    chargeStart = null;
    if (picker.pick(pointer.x, pointer.y, hit)) {
      sim.stomp(hit.x, hit.z, lerp(STOMP_IMPULSE, charge), lerp(STOMP_RADIUS, charge));
    }
  });

  window.addEventListener('keydown', (event) => {
    if (event.repeat) return;
    switch (event.code) {
      case 'F2':
      case 'Backquote':
        inspector.toggle();
        break;
      case 'Tab':
        if (!inspector.visible) return;
        inspector.cycleMode();
        break;
      case 'KeyP':
        paused = !paused;
        stepper.reset();
        break;
      case 'KeyR':
        sim.reset();
        break;
      default:
        return;
    }
    event.preventDefault();
  });

  function frame(now: number): void {
    const elapsed = (now - previous) / 1000;
    previous = now;

    const steps = paused ? 0 : stepper.advance(elapsed);
    if (steps > 0) {
      const before = performance.now();
      for (let n = 0; n < steps; n++) {
        // One opening drop, so the membrane is already alive when the page appears.
        if (sim.tick === 45) sim.stomp(0, 0, 260, 1.6);
        sim.step();
      }
      const cost = (performance.now() - before) / steps;
      stepMs += (cost - stepMs) * 0.05;
    }

    const over = pointer.inside && picker.pick(pointer.x, pointer.y, hit);
    if (over) {
      const charge = chargeNow(now);
      view.showReticle(hit.x, hit.z, lerp(STOMP_RADIUS, charge), charge);
      sim.membrane.sample(hit.x, hit.z, probe);
    } else {
      view.hideReticle();
    }

    view.sync(now / 1000);
    inspector.update({
      tick: sim.tick,
      time: sim.time,
      stepMs,
      paused,
      probe: over ? { ...probe, x: hit.x, z: hit.z } : null,
    });
    stage.render();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

start();
