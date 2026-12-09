import * as THREE from 'three';
import { cueForPhase, moodFor, panFor } from './audio/cues';
import { AudioEngine } from './audio/engine';
import { FixedStepper } from './core/fixedStepper';
import { FrameMeter } from './core/frameMeter';
import { QualityGovernor } from './core/qualityGovernor';
import { installDebugApi } from './debugApi';
import { Controls } from './input/controls';
import { SurfacePicker } from './input/surfacePicker';
import { createBackdrop, reframe } from './render/backdrop';
import { EnemyView, PlayerView } from './render/ballView';
import { Bursts } from './render/bursts';
import { FieldInspector } from './render/fieldInspector';
import { MembraneView } from './render/membraneView';
import { Stage } from './render/stage';
import { ARENAS } from './sim/arenas';
import type { Ball } from './sim/ball';
import { SIM_DT } from './sim/constants';
import { Director, type Difficulty, type Phase } from './sim/director';
import type { Enemy, EnemyKind } from './sim/enemy';
import { Hopper } from './sim/hopper';
import { createSurfaceSample } from './sim/membrane';
import { loadPhysics } from './sim/physics';
import { PLAYER } from './sim/player';
import { BREACH_RADIUS, ROLLER, TUNING } from './sim/kinds';
import type { Arc } from './sim/layout';
import { ROUNDS } from './sim/rounds';
import { Simulation } from './sim/simulation';
import { Training } from './sim/training';
import { Hud } from './ui/hud';
import { insertScore, loadScores, saveScores } from './ui/scores';
import { SETTING_ROWS, adjust, loadSettings, saveSettings } from './ui/settings';
import './styles.css';

const ARENA_KEY = 'slamwave.arena';

const DIFFICULTY_KEYS: Record<string, Difficulty> = {
  Digit1: 'easy',
  Digit2: 'normal',
  Digit3: 'hard',
};

/**
 * Roughly how far a stomp breaks a standard enemy, in metres, for the ring drawn while
 * charging. A guide fitted to measurements, not something the simulation uses.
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

  const director = new Director(ROUNDS);
  const stage = new Stage(canvas);
  const playerView = new PlayerView(PLAYER.radius);
  const enemyViews = new Map<Enemy, EnemyView>();
  const bursts = new Bursts(ROLLER.radius);
  stage.scene.add(playerView.object, bursts.object);

  const hud = new Hud();
  const controls = new Controls(canvas);
  const stepper = new FixedStepper(SIM_DT);

  // Everything below belongs to one arena and is rebuilt when another is chosen.
  let arena = ARENAS[0];
  let sim!: Simulation;
  let view!: MembraneView;
  let backdrop!: THREE.Group;
  /** Gaps a boss has knocked in the rim this game, for the frame drawn around it. */
  let brokenRim: Arc[] = [];
  /** Set while the player is being walked through the controls. */
  let training: Training | null = null;
  let picker!: SurfacePicker;
  let inspector!: FieldInspector;

  function enterArena(index: number): void {
    const wasOpen = inspector?.visible ?? false;
    if (sim) {
      stage.scene.remove(view.mesh, backdrop);
      view.dispose();
      inspector.remove();
      for (const enemyView of enemyViews.values()) {
        stage.scene.remove(enemyView.object);
        enemyView.dispose();
      }
      enemyViews.clear();
    }

    arena = ARENAS[(index + ARENAS.length) % ARENAS.length];
    sim = new Simulation(arena.build(), { start: arena.start, spawnRing: arena.spawnRing });
    director.reset();
    sim.director = director;

    view = new MembraneView(sim.membrane);
    backdrop = createBackdrop(arena.reach, arena.frame);
    brokenRim = [];
    training = null;
    stage.scene.add(view.mesh, backdrop);
    stage.frameArena(arena.reach);
    picker = new SurfacePicker(stage.camera, canvas, sim.membrane);
    inspector = new FieldInspector(hudRoot, sim.membrane);
    if (wasOpen) inspector.toggle();
    hud.showArena(arena.name, arena.blurb);
    stepper.reset();
  }

  let saved = 0;
  try {
    saved = ARENAS.findIndex((candidate) => candidate.id === localStorage.getItem(ARENA_KEY));
  } catch {
    // Storage can be switched off. The first arena is as good a place to start as any.
  }
  enterArena(Math.max(saved, 0));

  const audio = new AudioEngine();
  const meter = new FrameMeter();
  const governor = new QualityGovernor();
  let scriptMs = 0;
  const forcedInput = installDebugApi(
    () => sim,
    () => arena.id,
    audio,
    () => ({
      fps: meter.fps,
      worstFrameMs: meter.worst,
      scriptMs,
      renderScale: governor.scale,
      stepMs,
    }),
  );

  // The first draw of each kind of object stalls while its shader is built. Do that for every
  // enemy now, behind the start screen, and not mid-fight.
  const rehearsal = (Object.keys(TUNING) as EnemyKind[]).map(
    (kind) => new EnemyView(kind, TUNING[kind].radius),
  );
  for (const extra of rehearsal) stage.scene.add(extra.object);
  bursts.spawn(0, -500, 0);
  stage.renderer.compile(stage.scene, stage.camera);
  for (const extra of rehearsal) {
    stage.scene.remove(extra.object);
    extra.dispose();
  }

  // Browsers only let sound start from a key press or a click.
  const unlockAudio = (): void => audio.unlock();
  window.addEventListener('keydown', unlockAudio, { capture: true });
  window.addEventListener('pointerdown', unlockAudio, { capture: true });
  hud.setMuted(audio.muted);
  hud.showScores(loadScores(localStorage), null);

  let settings = loadSettings(localStorage);
  function applySettings(): void {
    audio.setVolumes(settings);
    governor.setMode(settings.graphics);
    stage.setScale(governor.scale);
  }
  applySettings();

  /** Puts a finished game on the high-score table. */
  function recordScore(): void {
    const result = insertScore(loadScores(localStorage), {
      arena: arena.name,
      score: director.score,
      round: director.round + 1,
      difficulty: director.difficulty,
      won: director.phase === 'won',
      date: new Date().toISOString().slice(0, 10),
    });
    saveScores(localStorage, result.table);
    hud.showScores(result.table, result.rank);
  }

  const pointer = { x: 0, y: 0, inside: false };
  const hit = new THREE.Vector3();
  const heading = { x: 0, z: -1 };
  const probe = createSurfaceSample();
  const ground = createSurfaceSample();
  let paused = false;
  let settingsOpen = false;
  let settingsRow = 0;
  // Set when opening the settings is what paused the game, so that closing them resumes it.
  let settingsPaused = false;
  let lastPhase: Phase | null = null;
  let stepMs = 0;
  let previous = performance.now();

  canvas.addEventListener('pointermove', (event) => {
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.inside = true;
  });
  canvas.addEventListener('pointerleave', () => (pointer.inside = false));

  function togglePause(): void {
    paused = !paused;
    hud.setPaused(paused);
    audio.playCue(paused ? 'pause' : 'resume');
    audio.setPaused(paused);
  }

  function toggleSettings(): void {
    settingsOpen = !settingsOpen;
    if (settingsOpen) {
      settingsPaused = !paused;
      hud.showSettings(settings, settingsRow);
    } else {
      hud.hideSettings();
    }
    if (settingsPaused) togglePause();
  }

  /** A key press while the settings are open. Returns false for a key they have no use for. */
  function settingsKey(code: string): boolean {
    switch (code) {
      case 'ArrowUp':
      case 'KeyW':
        settingsRow = (settingsRow + SETTING_ROWS.length - 1) % SETTING_ROWS.length;
        break;
      case 'ArrowDown':
      case 'KeyS':
        settingsRow = (settingsRow + 1) % SETTING_ROWS.length;
        break;
      case 'ArrowLeft':
      case 'KeyA':
      case 'ArrowRight':
      case 'KeyD': {
        const direction = code === 'ArrowRight' || code === 'KeyD' ? 1 : -1;
        settings = adjust(settings, SETTING_ROWS[settingsRow].id, direction);
        saveSettings(localStorage, settings);
        applySettings();
        audio.playCue('select');
        break;
      }
      default:
        return false;
    }
    hud.showSettings(settings, settingsRow);
    return true;
  }

  function restart(): void {
    sim.reset();
    training = null;
    if (brokenRim.length > 0 && arena.frame) {
      brokenRim = [];
      reframe(backdrop, arena.frame.radius, arena.frame.gaps);
    }
  }

  /** Enter, or its button on a gamepad. Returns false if there is nothing to start. */
  function confirm(): boolean {
    if (director.phase === 'ready') {
      if (training) restart();
      director.start();
    } else if (director.over) {
      restart();
      director.start();
    } else {
      return false;
    }
    audio.playCue('select');
    return true;
  }

  window.addEventListener('keydown', (event) => {
    if (event.repeat) return;
    if (settingsOpen && !['KeyO', 'Escape', 'KeyM'].includes(event.code)) {
      if (settingsKey(event.code)) event.preventDefault();
      return;
    }
    switch (event.code) {
      case 'Enter':
      case 'NumpadEnter':
        if (!confirm()) return;
        break;
      case 'KeyQ':
      case 'KeyE': {
        // The arena can only be changed between games.
        if (director.phase !== 'ready' && !director.over) return;
        const next = ARENAS.indexOf(arena) + (event.code === 'KeyE' ? 1 : -1);
        enterArena(next);
        try {
          localStorage.setItem(ARENA_KEY, arena.id);
        } catch {
          // See above.
        }
        audio.playCue('select');
        break;
      }
      case 'KeyT':
        // Training is offered from the start screen only.
        if (director.phase !== 'ready') return;
        if (training) restart();
        else training = new Training(sim);
        audio.playCue('select');
        break;
      case 'KeyN':
        if (!training || training.finished) return;
        training.skip();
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
        togglePause();
        break;
      case 'KeyO':
        toggleSettings();
        break;
      case 'Escape':
        if (!settingsOpen) return;
        toggleSettings();
        break;
      case 'Digit1':
      case 'Digit2':
      case 'Digit3':
        // Between rounds the number keys pick an upgrade; between games, the difficulty.
        if (director.phase === 'upgrade') {
          if (!director.choose(Number(event.code.slice(-1)) - 1)) return;
        } else if (director.phase === 'ready' || director.over) {
          director.difficulty = DIFFICULTY_KEYS[event.code];
        } else {
          return;
        }
        audio.playCue('select');
        break;
      case 'KeyR':
        restart();
        paused = false;
        hud.setPaused(false);
        audio.setPaused(false);
        break;
      default:
        return;
    }
    event.preventDefault();
  });

  const blended = { x: 0, y: 0, z: 0 };
  function blend(ball: Ball, by: number): void {
    blended.x = ball.previousX + (ball.x - ball.previousX) * by;
    blended.y = ball.previousY + (ball.y - ball.previousY) * by;
    blended.z = ball.previousZ + (ball.z - ball.previousZ) * by;
  }

  let frameCount = 0;

  function frame(now: number): void {
    const frameMs = now - previous;
    const elapsed = Math.min(frameMs / 1000, 0.25);
    previous = now;
    const shown = paused ? 0 : elapsed;
    const startedAt = performance.now();
    frameCount++;

    meter.add(frameMs);
    if (governor.observe(frameMs)) stage.setScale(governor.scale);

    stage.heading(heading);
    controls.read(heading, sim.input);
    const press = settingsOpen ? null : controls.takeMenuPress();
    if (press === 'pause') togglePause();
    if (press === 'confirm') confirm();
    Object.assign(sim.input, forcedInput());

    const steps = paused ? 0 : stepper.advance(elapsed);
    if (steps > 0) {
      const before = performance.now();
      for (let n = 0; n < steps; n++) sim.step();
      const cost = (performance.now() - before) / steps;
      stepMs += (cost - stepMs) * 0.05;
    }
    // Steps do not line up with frames, so everything is drawn part-way between its last two.
    const between = stepper.alpha;

    const events = sim.drainEvents();
    if (!paused) training?.update(events);
    hud.showTraining(training);
    for (const event of events) {
      audio.playEvent(event, panFor(event.x, event.z, heading, arena.reach));
      hud.react(event);
      if (event.type === 'breach' && arena.frame) {
        const { radius, gaps } = arena.frame;
        const angle = Math.atan2(event.z, event.x);
        brokenRim.push({
          angle: angle < 0 ? angle + Math.PI * 2 : angle,
          width: (2 * BREACH_RADIUS) / radius,
        });
        reframe(backdrop, radius, [...gaps, ...brokenRim]);
      }
    }
    const bossRound = director.rounds[director.round].boss === true;
    const cue = cueForPhase(lastPhase, director.phase, bossRound);
    if (cue) audio.playCue(cue);
    if (director.over && lastPhase !== director.phase) recordScore();
    lastPhase = director.phase;
    audio.setMood(moodFor(director.phase, bossRound));
    audio.setCharge(sim.player.charge);
    // The rumble changes slowly; no need to total the floor's energy every frame.
    if (frameCount % 4 === 0) audio.setRumble(sim.membrane.energy().total);

    const ball = sim.player.ball;
    const inPlay = director.phase !== 'lost';
    playerView.object.visible = inPlay;
    playerView.update(ball, shown, between);
    playerView.show(sim.player.charge, sim.player.anchored, sim.player.staggered);
    blend(ball, between);
    const playerX = blended.x;
    const playerZ = blended.z;
    if (inPlay) stage.follow(playerX, playerZ, elapsed);

    view.clearShadows();
    if (inPlay) {
      sim.membrane.sample(playerX, playerZ, ground);
      view.addShadow(playerX, playerZ, ball.radius, blended.y - ball.radius - ground.height);
    }

    for (const enemy of sim.enemies) {
      let enemyView = enemyViews.get(enemy);
      if (!enemyView) {
        enemyView = new EnemyView(enemy.kind, enemy.tuning.radius);
        enemyViews.set(enemy, enemyView);
        stage.scene.add(enemyView.object);
      }
      const body = enemy.ball;
      enemyView.update(body, shown, between);
      enemyView.show({
        // Edges brighten from resting load (1) up to the point a plate would go.
        strain: (enemy.load - 1) / (enemy.tuning.breakingLoad - 1),
        health: enemy.plates / enemy.tuning.plates,
        warning: enemy.state === 'windup',
        // A Hopper that has just landed cannot dodge: that is the moment to hit it.
        exposed: enemy.dazed || (enemy instanceof Hopper && !enemy.airborne && enemy.readiness < 1),
        hit: enemy.guarded,
        time: now / 1000,
      });
      blend(body, between);
      sim.membrane.sample(blended.x, blended.z, ground);
      view.addShadow(blended.x, blended.z, body.radius, blended.y - body.radius - ground.height);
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

    if (inPlay && sim.player.charge > 0) {
      const reach = stompReach(sim.player.charge, director.threat);
      view.showReticle(playerX, playerZ, Math.max(reach, ball.radius), sim.player.charge);
    } else {
      view.hideReticle();
    }

    view.sync(now / 1000, between);
    hud.update(sim, director, elapsed);

    // None of the inspector's work is done while it is closed.
    if (inspector.visible) {
      const over = pointer.inside && picker.pick(pointer.x, pointer.y, hit);
      if (over) sim.membrane.sample(hit.x, hit.z, probe);
      inspector.update({
        tick: sim.tick,
        time: sim.time,
        stepMs,
        fps: meter.fps,
        worstFrameMs: meter.worst,
        scriptMs,
        renderScale: governor.scale,
        paused,
        probe: over ? { ...probe, x: hit.x, z: hit.z } : null,
        player: ball,
      });
    }

    stage.render();
    scriptMs += (performance.now() - startedAt - scriptMs) * 0.05;
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

void start();
