import { describe, expect, it } from 'vitest';
import { FixedStepper } from '../../src/core/fixedStepper';
import { FrameMeter } from '../../src/core/frameMeter';
import { QUALITY_STEPS, QualityGovernor } from '../../src/core/qualityGovernor';
import { THE_DRUM } from '../../src/sim/arenas';
import { SIM_DT } from '../../src/sim/constants';
import { drumLayout } from '../../src/sim/layout';
import { Simulation } from '../../src/sim/simulation';

describe('blending between steps', () => {
  it('reports how far the present is between two steps', () => {
    const stepper = new FixedStepper(0.01);
    stepper.advance(0.014);
    expect(stepper.alpha).toBeCloseTo(0.4, 6);
    stepper.advance(0.003);
    expect(stepper.alpha).toBeCloseTo(0.7, 6);
    stepper.advance(0.003);
    expect(stepper.alpha).toBeCloseTo(0, 6);
  });

  it('always gives a blend between 0 and 1', () => {
    const stepper = new FixedStepper(SIM_DT);
    for (let frame = 0; frame < 2000; frame++) {
      stepper.advance(0.004 + (frame % 17) * 0.0011);
      expect(stepper.alpha).toBeGreaterThanOrEqual(0);
      expect(stepper.alpha).toBeLessThanOrEqual(1);
    }
  });

  it('advances evenly on a display that does not match the step rate', () => {
    // A 144 Hz display against 120 steps a second: frames get 0 or 1 step each,
    // yet step count plus blend, which is where things are drawn, moves on evenly.
    const stepper = new FixedStepper(SIM_DT);
    const frame = 1 / 144;
    let steps = 0;
    let before = 0;
    for (let n = 0; n < 500; n++) {
      steps += stepper.advance(frame);
      const drawnAt = steps - 1 + stepper.alpha;
      if (n > 0) expect(drawnAt - before).toBeCloseTo(frame / SIM_DT, 5);
      before = drawnAt;
    }
  });

  it('keeps where each ball was one step ago', () => {
    const sim = new Simulation(drumLayout(THE_DRUM));
    const ball = sim.player.ball;
    expect(ball.previousX).toBe(ball.x);

    sim.input.moveX = 1;
    for (let n = 0; n < 60; n++) sim.step();
    const before = ball.x;
    sim.step();

    expect(ball.previousX).toBe(before);
    expect(ball.x).toBeGreaterThan(before);
  });

  it('does not blend across a ball being put somewhere else', () => {
    const sim = new Simulation(drumLayout(THE_DRUM));
    const ball = sim.player.ball;
    ball.place(5, 3, -2);
    expect([ball.previousX, ball.previousY, ball.previousZ]).toEqual([ball.x, ball.y, ball.z]);
  });

  it('keeps the floor as it was one step ago', () => {
    const sim = new Simulation(drumLayout(THE_DRUM));
    sim.stomp(3, 0, 300, 1.5);
    for (let n = 0; n < 20; n++) sim.step();
    const before = sim.membrane.height.slice();
    sim.step();

    expect(sim.membrane.previousHeight).toEqual(before);
    expect(sim.membrane.height).not.toEqual(before);
  });

  it('has nothing to blend from after a reset', () => {
    const sim = new Simulation(drumLayout(THE_DRUM));
    sim.stomp(3, 0, 300, 1.5);
    for (let n = 0; n < 20; n++) sim.step();
    sim.reset();
    expect(sim.membrane.previousHeight.every((h) => h === 0)).toBe(true);
  });
});

describe('the frame meter', () => {
  it('reports the average rate and the worst frame', () => {
    const meter = new FrameMeter(4);
    for (const ms of [16, 16, 16, 32]) meter.add(ms);
    expect(meter.average).toBe(20);
    expect(meter.fps).toBe(50);
    expect(meter.worst).toBe(32);
  });

  it('forgets frames older than it was asked to remember', () => {
    const meter = new FrameMeter(3);
    meter.add(100);
    for (const ms of [10, 10, 10]) meter.add(ms);
    expect(meter.worst).toBe(10);
    expect(meter.count).toBe(3);
  });

  it('reports zero before any frame, and after a reset', () => {
    const meter = new FrameMeter();
    expect(meter.fps).toBe(0);
    meter.add(16);
    meter.reset();
    expect(meter.count).toBe(0);
    expect(meter.fps).toBe(0);
  });
});

describe('the resolution governor', () => {
  function feed(governor: QualityGovernor, ms: number, frames: number): number {
    let changes = 0;
    for (let n = 0; n < frames; n++) if (governor.observe(ms)) changes++;
    return changes;
  }

  it('leaves full resolution alone on a machine that keeps up', () => {
    const governor = new QualityGovernor();
    expect(feed(governor, 16.7, 5000)).toBe(0);
    expect(governor.scale).toBe(1);
  });

  it('leaves it alone on a fast display too', () => {
    const governor = new QualityGovernor();
    expect(feed(governor, 6.9, 5000)).toBe(0);
    expect(governor.level).toBe(0);
  });

  it('lowers the resolution when frames are slow, one level at a time', () => {
    const governor = new QualityGovernor();
    feed(governor, 25, 130);
    expect(governor.level).toBe(1);
    expect(governor.scale).toBe(QUALITY_STEPS[1]);
    feed(governor, 25, 130);
    expect(governor.level).toBe(2);
  });

  it('never goes below the lowest level', () => {
    const governor = new QualityGovernor();
    feed(governor, 40, 5000);
    expect(governor.level).toBe(QUALITY_STEPS.length - 1);
  });

  it('is not fooled by a single long frame', () => {
    const governor = new QualityGovernor();
    for (let n = 0; n < 3000; n++) governor.observe(n % 200 === 0 ? 90 : 16.7);
    expect(governor.level).toBe(0);
  });

  it('ignores a pause, such as the tab being hidden', () => {
    const governor = new QualityGovernor();
    for (let n = 0; n < 2000; n++) governor.observe(n % 50 === 0 ? 4000 : 16.7);
    expect(governor.level).toBe(0);
  });

  it('raises the resolution again once the machine has kept up for a while', () => {
    const governor = new QualityGovernor();
    feed(governor, 25, 130);
    expect(governor.level).toBe(1);
    feed(governor, 16.7, 2000);
    expect(governor.level).toBe(0);
  });

  it('waits longer each time raising it turns out to be a mistake', () => {
    // A machine that is fast at the lower level and slow at full resolution.
    const governor = new QualityGovernor();
    const changes: number[] = [];
    for (let n = 0; n < 60_000; n++) {
      if (governor.observe(governor.level === 0 ? 25 : 16.7)) changes.push(n);
    }
    // Each attempt at full resolution fails and drops straight back.
    const attempts = changes.filter((_, index) => index % 2 === 1);
    const gaps = attempts.slice(1).map((at, index) => at - attempts[index]);
    expect(gaps.length).toBeGreaterThan(2);
    expect(gaps[gaps.length - 1]).toBeGreaterThan(gaps[0] * 2);
    // And it spends nearly all of its time at the level that works.
    expect(governor.level).toBeLessThanOrEqual(1);
  });
});
