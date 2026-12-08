import { describe, expect, it } from 'vitest';
import { THE_DRUM } from '../../src/sim/arenas';
import { GRAVITY, SIM_DT } from '../../src/sim/constants';
import { drumLayout } from '../../src/sim/layout';
import { createSurfaceSample } from '../../src/sim/membrane';
import { PLAYER } from '../../src/sim/player';
import { Simulation } from '../../src/sim/simulation';

/** The Drum with its rim closed all the way round, which settles cleanly. */
function newSim(): Simulation {
  return new Simulation(drumLayout({ ...THE_DRUM, gaps: [] }));
}

function run(sim: Simulation, seconds: number): void {
  const steps = Math.round(seconds / SIM_DT);
  for (let n = 0; n < steps; n++) sim.step();
}

/** Long enough for the slow sloshing of the whole drum to die away. */
const SETTLE = 16;

describe('a ball resting on the membrane', () => {
  it('settles and stays put', () => {
    const sim = newSim();
    run(sim, SETTLE);

    const ball = sim.player.ball;
    expect(ball.grounded).toBe(true);
    expect(Math.abs(ball.vy)).toBeLessThan(0.02);
    expect(Math.hypot(ball.x, ball.z)).toBeLessThan(0.05);
  });

  it('is held up by exactly its own weight', () => {
    const sim = newSim();
    run(sim, SETTLE);

    const weight = PLAYER.mass * GRAVITY;
    expect(sim.player.ball.support).toBeGreaterThan(weight * 0.96);
    expect(sim.player.ball.support).toBeLessThan(weight * 1.04);
  });

  it('sits on the surface without sinking far into it', () => {
    const sim = newSim();
    run(sim, 6);

    const ball = sim.player.ball;
    const surface = sim.membrane.sample(ball.x, ball.z, createSurfaceSample()).height;
    const gap = ball.y - ball.radius - surface;
    expect(gap).toBeLessThan(0);
    expect(gap).toBeGreaterThan(-0.05);
  });

  it('makes a dent that is deepest under the ball and fades with distance', () => {
    const sim = newSim();
    run(sim, 6);

    const sample = createSurfaceSample();
    const under = sim.membrane.sample(0, 0, sample).height;
    const near = sim.membrane.sample(2, 0, sample).height;
    const far = sim.membrane.sample(8, 0, sample).height;

    expect(under).toBeLessThan(-0.25);
    expect(under).toBeGreaterThan(-1);
    expect(near).toBeGreaterThan(under);
    expect(far).toBeGreaterThan(near);
    expect(far).toBeLessThan(0);
  });

  it('dents the floor more the heavier it is', () => {
    const light = newSim();
    const heavy = newSim();
    heavy.player.ball.setMass(PLAYER.mass * 2);
    run(light, SETTLE);
    run(heavy, SETTLE);

    const sample = createSurfaceSample();
    const lightDent = light.membrane.sample(0, 0, sample).height;
    const heavyDent = heavy.membrane.sample(0, 0, sample).height;
    expect(heavyDent / lightDent).toBeGreaterThan(1.9);
    expect(heavyDent / lightDent).toBeLessThan(2.1);
  });
});

describe('rolling', () => {
  it('moves the way it is steered and levels off at top speed', () => {
    const sim = newSim();
    run(sim, 2);
    sim.input.moveX = 1;
    run(sim, 2);

    const ball = sim.player.ball;
    expect(ball.x).toBeGreaterThan(6);
    expect(Math.abs(ball.z)).toBeLessThan(0.2);
    expect(ball.speed).toBeGreaterThan(PLAYER.speed * 0.8);
    expect(ball.speed).toBeLessThan(PLAYER.speed * 1.1);
  });

  it('goes no faster diagonally than straight', () => {
    const sim = newSim();
    run(sim, 2);
    sim.input.moveX = 1;
    sim.input.moveZ = 1;
    run(sim, 1.5);
    expect(sim.player.ball.speed).toBeLessThan(PLAYER.speed * 1.1);
  });

  it('stops soon after the input is released', () => {
    const sim = newSim();
    run(sim, 2);
    sim.input.moveX = 1;
    run(sim, 1.5);
    sim.input.moveX = 0;
    run(sim, 1);
    expect(sim.player.ball.speed).toBeLessThan(0.4);
  });

  it('carries its dent along', () => {
    const sim = newSim();
    run(sim, 2);
    sim.input.moveZ = -1;
    run(sim, 1.2);
    sim.input.moveZ = 0;
    run(sim, 5);

    const ball = sim.player.ball;
    const sample = createSurfaceSample();
    const under = sim.membrane.sample(ball.x, ball.z, sample).height;
    const whereItStarted = sim.membrane.sample(0, 0, sample).height;
    expect(ball.z).toBeLessThan(-4);
    expect(under).toBeLessThan(-0.25);
    expect(whereItStarted).toBeGreaterThan(under * 0.6);
  });

  it('stays in contact and stable through a long stretch of hard steering', () => {
    const sim = newSim();
    let airborne = 0;
    let worstEnergy = 0;
    for (let n = 0; n < 120 * 30; n++) {
      // Circle the arena, reversing every few seconds, and turn back before the rim.
      const t = n * SIM_DT;
      const turn = Math.floor(t / 4) % 2 ? -1 : 1;
      const { x, z } = sim.player.ball;
      const out = Math.hypot(x, z);
      sim.input.moveX = out > 7 ? -x / out : Math.cos(t * 1.3) * turn;
      sim.input.moveZ = out > 7 ? -z / out : Math.sin(t * 1.3);
      sim.step();
      if (!sim.player.ball.grounded) airborne++;
      worstEnergy = Math.max(worstEnergy, sim.membrane.energy().total);
    }

    expect(sim.falls).toBe(0);
    expect(airborne).toBeLessThan(120);
    expect(sim.membrane.peakHeight()).toBeLessThan(1.5);
    expect(worstEnergy).toBeLessThan(5000);
  });
});

describe('slopes and edges', () => {
  it('holds its place on the gentle slope of a neighbouring dent', () => {
    const sim = newSim();
    const ball = sim.player.ball;
    run(sim, 3);
    ball.place(4, sim.membrane.sample(4, 0, createSurfaceSample()).height + ball.radius, 0);

    // A steady 2 kN load at the centre stands in for a heavy neighbour.
    for (let n = 0; n < 120 * 4; n++) {
      sim.membrane.applyForce(0, 0, -2000, 0.8);
      sim.step();
    }

    expect(ball.x).toBeLessThan(4);
    expect(ball.x).toBeGreaterThan(3);
  });

  it('falls when it leaves the arena and is put back in the middle', () => {
    const sim = newSim();
    run(sim, 2);
    sim.input.moveX = 1;
    for (let n = 0; n < 120 * 10 && sim.falls === 0; n++) sim.step();

    expect(sim.falls).toBe(1);
    sim.input.moveX = 0;
    run(sim, 2);
    expect(Math.hypot(sim.player.ball.x, sim.player.ball.z)).toBeLessThan(3);
    expect(sim.player.ball.grounded).toBe(true);
  });

  it('is repeatable: the same input gives the same path', () => {
    const paths = [newSim(), newSim()].map((sim) => {
      for (let n = 0; n < 600; n++) {
        sim.input.moveX = n < 300 ? 1 : -0.5;
        sim.input.moveZ = Math.sin(n / 40);
        sim.step();
      }
      const { x, y, z } = sim.player.ball;
      return { x, y, z, energy: sim.membrane.energy().total };
    });
    expect(paths[0]).toEqual(paths[1]);
  });
});
