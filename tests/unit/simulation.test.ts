import { describe, expect, it } from 'vitest';
import { FixedStepper } from '../../src/core/fixedStepper';
import { THE_DRUM } from '../../src/sim/arenas';
import { SIM_DT } from '../../src/sim/constants';
import { drumLayout } from '../../src/sim/layout';
import { COURANT_LIMIT, createSurfaceSample } from '../../src/sim/membrane';
import { Simulation } from '../../src/sim/simulation';

describe('Simulation', () => {
  it('builds the Drum with room to spare under the stability limit', () => {
    const sim = new Simulation(drumLayout(THE_DRUM));
    expect(sim.membrane.courant).toBeLessThan(COURANT_LIMIT / 2);
  });

  it('counts ticks and simulated time', () => {
    const sim = new Simulation(drumLayout(THE_DRUM));
    for (let n = 0; n < 240; n++) sim.step();
    expect(sim.tick).toBe(240);
    expect(sim.time).toBeCloseTo(2, 9);
  });

  it('always stomps downwards, whatever the sign of the impulse', () => {
    for (const impulse of [250, -250]) {
      const sim = new Simulation(drumLayout(THE_DRUM));
      expect(sim.stomp(0, 0, impulse, 1.5)).toBe(true);
      for (let n = 0; n < 10; n++) sim.step();
      expect(sim.membrane.sample(0, 0, createSurfaceSample()).height).toBeLessThan(-0.05);
    }
  });

  it('sends the wave out to the rim at the speed of rubber', () => {
    const sim = new Simulation(drumLayout(THE_DRUM));
    const sample = createSurfaceSample();
    sim.stomp(0, 0, 300, 1.5);

    // 9 m/s for one second: the front has passed 6 m but is nowhere near 14 m.
    for (let n = 0; n < 120; n++) sim.step();
    expect(Math.abs(sim.membrane.sample(6, 0, sample).height)).toBeGreaterThan(0.01);
    expect(Math.abs(sim.membrane.sample(14, 0, sample).height)).toBeLessThan(0.001);
  });

  it('goes back to a flat membrane on reset', () => {
    const sim = new Simulation(drumLayout(THE_DRUM));
    sim.stomp(2, 2, 300, 1.5);
    for (let n = 0; n < 50; n++) sim.step();

    sim.reset();

    expect(sim.tick).toBe(0);
    expect(sim.membrane.peakHeight()).toBe(0);
    expect(sim.membrane.energy().total).toBe(0);
  });
});

describe('FixedStepper', () => {
  it('runs one step per step length of real time', () => {
    const stepper = new FixedStepper(SIM_DT);
    expect(stepper.advance(SIM_DT)).toBe(1);
    expect(stepper.advance(SIM_DT * 2)).toBe(2);
  });

  it('carries leftover time into the next frame', () => {
    const stepper = new FixedStepper(0.01);
    expect(stepper.advance(0.006)).toBe(0);
    expect(stepper.advance(0.006)).toBe(1);
    expect(stepper.advance(0.008)).toBe(1);
  });

  it('runs the right number of steps over many uneven frames', () => {
    const stepper = new FixedStepper(SIM_DT);
    let steps = 0;
    for (let frame = 0; frame < 600; frame++) steps += stepper.advance(frame % 2 ? 0.013 : 0.02);
    expect(steps).toBe(Math.floor((300 * 0.013 + 300 * 0.02) / SIM_DT));
  });

  it('caps a long stall and drops the backlog', () => {
    const stepper = new FixedStepper(0.01, 5);
    expect(stepper.advance(2)).toBe(5);
    expect(stepper.advance(0.01)).toBe(1);
  });

  it('ignores zero, negative and invalid frame times', () => {
    const stepper = new FixedStepper(0.01);
    expect(stepper.advance(0)).toBe(0);
    expect(stepper.advance(-1)).toBe(0);
    expect(stepper.advance(Number.NaN)).toBe(0);
  });
});
