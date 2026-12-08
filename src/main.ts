import * as THREE from 'three';
import { cueForPhase, moodFor, panFor } from './audio/cues';
import { AudioEngine } from './audio/engine';
import { FixedStepper } from './core/fixedStepper';
import { installDebugApi } from './debugApi';
import { Controls } from './input/controls';
import { SurfacePicker } from './input/surfacePicker';
import { createBackdrop } from './render/backdrop';
import { EnemyView, PlayerView } from './render/ballView';
import { Bursts } from './render/bursts';
import { FieldInspector } from './render/fieldInspector';
import { MembraneView } from './render/membraneView';
import { Stage } from './render/stage';
import { THE_DRUM } from './sim/arenas';
import { SIM_DT } from './sim/constants';
import { Director, type Difficulty, type Phase } from './sim/director';
import type { Enemy } from './sim/enemy';
import { Hopper } from './sim/hopper';
import { drumLayout } from './sim/layout';
import { createSurfaceSample } from './sim/membrane';
import { loadPhysics } from './sim/physics';
import { PLAYER } from './sim/player';
import { ROLLER } from './sim/kinds';
import { ROUNDS } from './sim/rounds';
import { Simulation } from './sim/simulation';
import { Hud } from './ui/hud';
import './styles.css';

const DIFFICULTY_KEYS: Record<string, Difficulty> = {
  Digit1: 'easy',
  Digit2: 'normal',
  Digit3: 'hard',
};

/**
 * Roughly how far a stomp will break a standard enemy, in metres, for the
 * ring drawn on the floor while charging. It is a guide fitted to measured
 * results, not something the simulation uses: a full stomp reaches about
 * four and a half metres, half a charge about two, and tougher enemies in
 * later rounds bring it in.
 */
function stompReach(charge: number, threat: number): number {
  return 4.6 * Math.pow(charge, 1.2) * (1 - 0.25 * Math.min(threat, 1));
}

async function start(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#stage')!;
  const hudRoot = document.querySelector<HTMLElement>('#hud')!;

  if (!canvas.getContext('webgl2')) {
    document.body.classList.add('unsupported');
    return;
  }

  await loadPhysics();

  const sim = new Simulation(drumLayout(THE_DRUM));
  const director = new Director(ROUNDS);
  sim.director = director;

  const stage = new Stage(canvas);
  const view = new MembraneView(sim.membrane);
  const playerView = new PlayerView(PLAYER.radius);
  const enemyViews = new Map<Enemy, EnemyView>();
  const bursts = new Bursts(ROLLER.radius);
  stage.scene.add(
    view.mesh,
    playerView.object,
    bursts.object,
    createBackdrop(THE_DRUM.radius, THE_DRUM.gaps),
  );

  const hud = new Hud();
  const controls = new Controls(canvas);
  const picker = new SurfacePicker(stage.camera, canvas, sim.membrane);
  const inspector = new FieldInspector(hudRoot, sim.membrane);
  const stepper = new FixedStepper(SIM_DT);
  const audio = new AudioEngine();
  const forcedInput = installDebugApi(sim, audio);

  // Browsers only let sound start from a key press or a click.
  const unlockAudio = (): void => audio.unlock();
  window.addEventListener('keydown', unlockAudio, { capture: true });
  window.addEventListener('pointerdown', unlockAudio, { capture: true });
  hud.setMuted(audio.muted);

  const pointer = { x: 0, y: 0, inside: false };
  const hit = new THREE.Vector3();
  const heading = { x: 0, z: -1 };
  const probe = createSurfaceSample();
  const ground = createSurfaceSample();
  let paused = false;
  let lastPhase: Phase | null = null;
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
      case 'Enter':
      case 'NumpadEnter':
        // Starts the first game, or a fresh one once this one is over.
        if (director.phase === 'ready') {
          director.start();
        } else if (director.over) {
          sim.reset();
          director.start();
        } else {
          return;
        }
        audio.playCue('select');
        break;
      case 'KeyM':
        audio.toggleMute();
        hud.setMuted(audio.muted);
        break;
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
        hud.setPaused(paused);
        audio.playCue(paused ? 'pause' : 'resume');
        audio.setPaused(paused);
        stepper.reset();
        break;
      case 'Digit1':
      case 'Digit2':
      case 'Digit3':
        // Difficulty can only be changed between games.
        if (director.phase !== 'ready' && !director.over) return;
        director.difficulty = DIFFICULTY_KEYS[event.code];
        audio.playCue('select');
        break;
      case 'KeyR':
        sim.reset();
        paused = false;
        hud.setPaused(false);
        audio.setPaused(false);
        break;
      default:
        return;
    }
    event.preventDefault();
  });

  function frame(now: number): void {
    const elapsed = Math.min((now - previous) / 1000, 0.25);
    previous = now;
    const shown = paused ? 0 : elapsed;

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

    // Sound: one effect per thing that happened, placed left or right by where it was.
    for (const event of sim.drainEvents()) {
      audio.playEvent(event, panFor(event.x, event.z, heading, THE_DRUM.radius));
    }
    const bossRound = director.rounds[director.round].boss === true;
    const cue = cueForPhase(lastPhase, director.phase, bossRound);
    if (cue) audio.playCue(cue);
    lastPhase = director.phase;
    audio.setMood(moodFor(director.phase, bossRound));
    audio.setCharge(sim.player.charge);
    audio.setRumble(sim.membrane.energy().total);

    const ball = sim.player.ball;
    const inPlay = director.phase !== 'lost';
    playerView.object.visible = inPlay;
    playerView.update(ball, shown);
    playerView.show(sim.player.charge, sim.player.anchored, sim.player.staggered);
    if (inPlay) stage.follow(ball.x, ball.z, elapsed);

    view.clearShadows();
    if (inPlay) {
      sim.membrane.sample(ball.x, ball.z, ground);
      view.addShadow(ball.x, ball.z, ball.radius, ball.y - ball.radius - ground.height);
    }

    for (const enemy of sim.enemies) {
      let enemyView = enemyViews.get(enemy);
      if (!enemyView) {
        enemyView = new EnemyView(enemy.kind, enemy.tuning.radius);
        enemyViews.set(enemy, enemyView);
        stage.scene.add(enemyView.object);
      }
      const body = enemy.ball;
      enemyView.update(body, shown);
      enemyView.show({
        // Edges brighten from resting load (1) up to the point a plate would go.
        strain: (enemy.load - 1) / (enemy.tuning.breakingLoad - 1),
        health: enemy.plates / enemy.tuning.plates,
        warning: enemy.state === 'windup',
        // A Hopper that has just landed cannot dodge: that is the moment to hit it.
        exposed: enemy instanceof Hopper && !enemy.airborne && enemy.readiness < 1,
        hit: enemy.guarded,
        time: now / 1000,
      });
      sim.membrane.sample(body.x, body.z, ground);
      view.addShadow(body.x, body.z, body.radius, body.y - body.radius - ground.height);
    }
    for (const [enemy, enemyView] of enemyViews) {
      if (sim.enemies.includes(enemy)) continue;
      if (enemy.broken) {
        bursts.spawn(enemy.ball.x, enemy.ball.y, enemy.ball.z, enemy.tuning.radius / ROLLER.radius);
      }
      stage.scene.remove(enemyView.object);
      enemyView.dispose();
      enemyViews.delete(enemy);
    }
    bursts.update(shown);

    // While a stomp charges, a ring on the floor shows about how far it will reach.
    if (inPlay && sim.player.charge > 0) {
      const reach = stompReach(sim.player.charge, director.threat);
      view.showReticle(ball.x, ball.z, Math.max(reach, ball.radius), sim.player.charge);
    } else {
      view.hideReticle();
    }

    const over = pointer.inside && picker.pick(pointer.x, pointer.y, hit);
    if (over) sim.membrane.sample(hit.x, hit.z, probe);

    view.sync(now / 1000);
    hud.update(sim, director, elapsed);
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
