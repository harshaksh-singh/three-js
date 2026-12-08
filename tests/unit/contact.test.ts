import { describe, expect, it } from 'vitest';
import { Ball } from '../../src/sim/ball';
import { SIM_DT } from '../../src/sim/constants';
import { pressOnMembrane } from '../../src/sim/contact';
import { drumLayout, sheetLayout } from '../../src/sim/layout';
import { Membrane, createSurfaceSample } from '../../src/sim/membrane';
import { RAPIER } from '../../src/sim/physics';

/** A membrane, an engine world and loose balls, stepped the way the game steps them. */
function bench(membrane: Membrane) {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  world.timestep = SIM_DT;
  const balls: Ball[] = [];
  const sample = createSurfaceSample();

  return {
    membrane,
    add(x: number, y: number, z: number, mass = 25, radius = 0.45): Ball {
      const ball = new Ball(world, { radius, mass, x, y, z });
      balls.push(ball);
      return ball;
    },
    run(seconds: number, eachStep?: () => void): void {
      for (let n = 0; n < Math.round(seconds / SIM_DT); n++) {
        eachStep?.();
        for (const ball of balls) pressOnMembrane(ball, membrane, sample);
        membrane.step();
        for (const ball of balls) ball.pushForces(SIM_DT);
        world.step();
        for (const ball of balls) ball.pull();
      }
    },
  };
}

function drum(): Membrane {
  return new Membrane(drumLayout({ size: 96, spacing: 0.32, radius: 13, rimWidth: 0.9 }), SIM_DT);
}

describe('contact between a loose ball and the membrane', () => {
  it('lets a ball roll into the dent of a heavier neighbour', () => {
    const b = bench(drum());
    const ball = b.add(4, 0.45, 0);

    // With little to slow it, the ball swings through the bottom of the dent
    // and back like a pendulum, so look at how close it gets, not where it ends.
    let closest = Infinity;
    b.run(5, () => {
      b.membrane.applyForce(0, 0, -2000, 0.8);
      closest = Math.min(closest, Math.abs(ball.x));
    });

    expect(closest).toBeLessThan(0.5);
    expect(Math.abs(ball.x)).toBeLessThan(4);
    expect(Math.abs(ball.z)).toBeLessThan(0.1);
  });

  it('throws a ball into the air when the surface rises fast under it', () => {
    const b = bench(drum());
    const ball = b.add(0, 0.45, 0);
    b.run(3);
    const resting = ball.y;

    b.membrane.applyImpulse(0, 0, 900, 1.5);
    let highest = resting;
    let airborne = 0;
    b.run(1.5, () => {
      highest = Math.max(highest, ball.y);
      if (!ball.grounded) airborne++;
    });

    expect(highest - resting).toBeGreaterThan(0.5);
    expect(airborne).toBeGreaterThan(20);
  });

  it('never pulls: a ball left in mid-air simply falls', () => {
    const b = bench(drum());
    const ball = b.add(2, 4, 0);

    b.run(0.5);

    expect(ball.grounded).toBe(false);
    expect(ball.support).toBe(0);
    // Free fall for half a second.
    expect(ball.vy).toBeCloseTo(-9.81 * 0.5, 1);
    expect(b.membrane.peakHeight()).toBe(0);
  });

  it('makes a bigger wave the further a ball falls', () => {
    const peaks = [1, 4].map((height) => {
      const b = bench(drum());
      b.add(0, 0.45 + height, 0);
      let peak = 0;
      b.run(2, () => (peak = Math.max(peak, b.membrane.energy().total)));
      return peak;
    });

    expect(peaks[0]).toBeGreaterThan(50);
    expect(peaks[1]).toBeGreaterThan(peaks[0] * 2);
  });

  it('gives the membrane the momentum a landing ball loses', () => {
    const b = bench(drum());
    const ball = b.add(0, 3, 0, 40);
    let before = 0;
    let lowest = 0;
    b.run(1.2, () => {
      if (!ball.grounded) before = ball.vy * ball.mass;
      lowest = Math.min(lowest, b.membrane.momentum());
    });

    // The membrane ends up carrying downward momentum of the same order as the ball brought.
    expect(before).toBeLessThan(-200);
    expect(lowest).toBeLessThan(before * 0.5);
  });

  it('lets a ball drop through where there is no membrane', () => {
    const b = bench(new Membrane(sheetLayout(48, 0.32), SIM_DT));
    const on = b.add(0, 0.45, 0);
    const off = b.add(12, 0.45, 0);

    b.run(2);

    expect(on.grounded).toBe(true);
    expect(on.y).toBeGreaterThan(-1.5);
    expect(off.y).toBeLessThan(-10);
  });

  it('keeps two balls apart when they roll into the same dent', () => {
    const b = bench(drum());
    const left = b.add(-2, 0.45, 0);
    const right = b.add(2, 0.45, 0);

    let closest = Infinity;
    b.run(8, () => {
      b.membrane.applyForce(0, 0, -1500, 0.8);
      closest = Math.min(closest, Math.hypot(left.x - right.x, left.y - right.y, left.z - right.z));
    });

    // Radii add up to 0.9 m; the engine allows a couple of centimetres of overlap.
    expect(closest).toBeGreaterThan(0.85);
    expect(Math.abs(left.x - right.x)).toBeLessThan(1.6);
  });
});

describe('a ball underneath the membrane', () => {
  it('is not pushed on at all', () => {
    const b = bench(drum());
    const ball = b.add(0, -5, 0);

    b.run(0.5);

    expect(ball.grounded).toBe(false);
    expect(ball.vy).toBeLessThan(-4);
    expect(b.membrane.peakHeight()).toBe(0);
  });
});
