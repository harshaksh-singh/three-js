import * as THREE from 'three';
import { FixedStepper } from './core/fixedStepper';
import { installDebugApi } from './debugApi';
import { Controls } from './input/controls';
import { SurfacePicker } from './input/surfacePicker';
import { createBackdrop } from './render/backdrop';
import { PlayerView, RollerView } from './render/ballView';
import { Bursts } from './render/bursts';
import { FieldInspector } from './render/fieldInspector';
import { MembraneView } from './render/membraneView';
import { Stage } from './render/stage';
import { THE_DRUM } from './sim/arenas';
import { SIM_DT } from './sim/constants';
import { drumLayout } from './sim/layout';
import { createSurfaceSample } from './sim/membrane';
import { loadPhysics } from './sim/physics';
import { PLAYER } from './sim/player';
import { ROLLER, type Roller } from './sim/roller';
import { Simulation } from './sim/simulation';
import { RollerSpawner } from './sim/spawner';
import './styles.css';

async function start(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#stage')!;
  const hud = document.querySelector<HTMLElement>('#hud')!;

  if (!canvas.getContext('webgl2')) {
    document.body.classList.add('unsupported');
    return;
  }

  await loadPhysics();

  const sim = new Simulation(drumLayout(THE_DRUM));
  // Until there are proper rounds, a handful of Rollers keep arriving.
  sim.spawner = new RollerSpawner(4, 3.5, 12);
  const stage = new Stage(canvas);
  const view = new MembraneView(sim.membrane);
  const playerView = new PlayerView(PLAYER.radius);
  const rollerViews = new Map<Roller, RollerView>();
  const bursts = new Bursts(ROLLER.radius);
  stage.scene.add(view.mesh, playerView.object, bursts.object, createBackdrop(THE_DRUM.radius));

  const stats = {
    rollers: document.querySelector<HTMLElement>('#stat-rollers')!,
    broken: document.querySelector<HTMLElement>('#stat-broken')!,
    ringOuts: document.querySelector<HTMLElement>('#stat-ringouts')!,
    falls: document.querySelector<HTMLElement>('#stat-falls')!,
  };

  const controls = new Controls(canvas);
  const picker = new SurfacePicker(stage.camera, canvas, sim.membrane);
  const inspector = new FieldInspector(hud, sim.membrane);
  const stepper = new FixedStepper(SIM_DT);
  const forcedInput = installDebugApi(sim);

  const pointer = { x: 0, y: 0, inside: false };
  const hit = new THREE.Vector3();
  const heading = { x: 0, z: -1 };
  const probe = createSurfaceSample();
  const ground = createSurfaceSample();
  let paused = false;
  let stepMs = 0;
  let previous = performance.now();

  canvas.addEventListener('pointermove', (event) => {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.inside = true;
  });
  canvas.addEventListener('pointerleave', () => (pointer.inside = false));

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
    const elapsed = Math.min((now - previous) / 1000, 0.25);
    previous = now;

    stage.heading(heading);
    controls.read(heading, sim.input);
    Object.assign(sim.input, forcedInput());

    const steps = paused ? 0 : stepper.advance(elapsed);
    if (steps > 0) {
      const before = performance.now();
      for (let n = 0; n < steps; n++) sim.step();
      const cost = (performance.now() - before) / steps;
      stepMs += (cost - stepMs) * 0.05;
    }

    const ball = sim.player.ball;
    playerView.update(ball, paused ? 0 : elapsed);
    playerView.show(sim.player.charge, sim.player.anchored);
    stage.follow(ball.x, ball.z, elapsed);

    view.clearShadows();
    sim.membrane.sample(ball.x, ball.z, ground);
    view.addShadow(ball.x, ball.z, ball.radius, ball.y - ball.radius - ground.height);

    const shown = paused ? 0 : elapsed;
    for (const roller of sim.rollers) {
      let rollerView = rollerViews.get(roller);
      if (!rollerView) {
        rollerView = new RollerView(ROLLER.radius);
        rollerViews.set(roller, rollerView);
        stage.scene.add(rollerView.object);
      }
      const body = roller.ball;
      rollerView.update(body, shown);
      // Edges brighten from resting load (1) up to the breaking point.
      rollerView.show((roller.load - 1) / (ROLLER.breakingLoad - 1));
      sim.membrane.sample(body.x, body.z, ground);
      view.addShadow(body.x, body.z, body.radius, body.y - body.radius - ground.height);
    }
    for (const [roller, rollerView] of rollerViews) {
      if (sim.rollers.includes(roller)) continue;
      if (roller.broken) bursts.spawn(roller.ball.x, roller.ball.y, roller.ball.z);
      stage.scene.remove(rollerView.object);
      rollerView.dispose();
      rollerViews.delete(roller);
    }
    bursts.update(shown);

    stats.rollers.textContent = String(sim.rollers.length);
    stats.broken.textContent = String(sim.shattered);
    stats.ringOuts.textContent = String(sim.ringOuts);
    stats.falls.textContent = String(sim.falls);

    // While a stomp charges, a ring on the floor grows with it.
    if (sim.player.charge > 0) {
      view.showReticle(ball.x, ball.z, 0.9 + 1.3 * sim.player.charge, sim.player.charge);
    } else {
      view.hideReticle();
    }

    const over = pointer.inside && picker.pick(pointer.x, pointer.y, hit);
    if (over) sim.membrane.sample(hit.x, hit.z, probe);

    view.sync(now / 1000);
    inspector.update({
      tick: sim.tick,
      time: sim.time,
      stepMs,
      paused,
      probe: over ? { ...probe, x: hit.x, z: hit.z } : null,
      player: ball,
    });
    stage.render();
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

void start();
