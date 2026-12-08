import { describe, expect, it } from 'vitest';
import { THE_DRUM } from '../../src/sim/arenas';
import { SIM_DT } from '../../src/sim/constants';
import { drumLayout } from '../../src/sim/layout';
import { createSurfaceSample } from '../../src/sim/membrane';
import { PLAYER, type PlayerInput } from '../../src/sim/player';
import { Simulation } from '../../src/sim/simulation';

type Script = (input: PlayerInput, step: number) => void;

interface Trace {
  sim: Simulation;
  /** Highest and lowest the ball got, relative to where it rested. */
  rise: number;
  sink: number;
  /** Fastest downward speed of the ball. */
  plunge: number;
  /** Most energy the membrane held at any moment. */
  peakEnergy: number;
  /** Fastest the surface moved 5 m from the centre: how hard the wave hits there. */
  waveSpeed: number;
  /** Deepest the ball pushed into the surface, in metres. */
  deepest: number;
  airSteps: number;
}

/** Lets the ball settle for a few seconds, then plays a script and records what happened. */
function play(script: Script, seconds = 4): Trace {
  const sim = new Simulation(drumLayout(THE_DRUM));
  for (let n = 0; n < 480; n++) sim.step();

  const ball = sim.player.ball;
  const rest = ball.y;
  const sample = createSurfaceSample();
  const trace: Trace = {
    sim,
    rise: 0,
    sink: 0,
    plunge: 0,
    peakEnergy: 0,
    waveSpeed: 0,
    deepest: 0,
    airSteps: 0,
  };

  for (let n = 0; n < Math.round(seconds / SIM_DT); n++) {
    script(sim.input, n);
    sim.step();
    trace.rise = Math.max(trace.rise, ball.y - rest);
    trace.sink = Math.min(trace.sink, ball.y - rest);
    trace.plunge = Math.min(trace.plunge, ball.vy);
    trace.peakEnergy = Math.max(trace.peakEnergy, sim.membrane.energy().total);
    trace.waveSpeed = Math.max(
      trace.waveSpeed,
      Math.abs(sim.membrane.sample(5, 0, sample).velocity),
    );
    trace.deepest = Math.max(trace.deepest, ball.depth);
    if (!ball.grounded) trace.airSteps++;
  }
  return trace;
}

const idle: Script = () => {};
const jump: Script = (input, n) => (input.jump = n < 3);
const stompFor =
  (steps: number): Script =>
  (input, n) =>
    (input.stomp = n < steps);

describe('jumping', () => {
  it('lifts the ball about as high as its take-off speed allows', () => {
    const trace = play(jump);
    const ideal = PLAYER.jumpSpeed ** 2 / (2 * 9.81);
    expect(trace.rise).toBeGreaterThan(ideal * 0.75);
    expect(trace.rise).toBeLessThan(ideal * 1.25);
    expect(trace.airSteps).toBeGreaterThan(90);
  });

  it('comes back down and stays on the arena', () => {
    const { sim } = play(jump, 5);
    const ball = sim.player.ball;
    const surface = sim.membrane.sample(ball.x, ball.z, createSurfaceSample()).height;

    // It may still be bobbing on the membrane, but it is not flying.
    expect(ball.y - ball.radius - surface).toBeLessThan(0.25);
    expect(sim.falls).toBe(0);
  });

  it('kicks the floor down as it pushes off', () => {
    const sim = new Simulation(drumLayout(THE_DRUM));
    for (let n = 0; n < 480; n++) sim.step();
    const before = sim.membrane.momentum();

    sim.input.jump = true;
    for (let n = 0; n < PLAYER.jumpPushSteps + 1; n++) sim.step();

    // The floor has taken most of the jump's impulse. Not all: it also stops
    // carrying the ball's weight as the ball leaves, which pushes it back up.
    const kick = PLAYER.mass * PLAYER.jumpSpeed;
    expect(sim.membrane.momentum() - before).toBeLessThan(-kick * 0.6);
  });

  it('sends a wave across the arena', () => {
    expect(play(jump).waveSpeed).toBeGreaterThan(play(idle).waveSpeed * 4);
  });

  it('cannot be repeated in mid-air', () => {
    const once = play(jump);
    const twice = play((input, n) => (input.jump = n < 3 || (n > 40 && n < 44)));
    expect(twice.rise).toBeCloseTo(once.rise, 3);
  });

  it('fires on landing when pressed just before it', () => {
    // Find the step on which a plain jump comes down.
    const probe = new Simulation(drumLayout(THE_DRUM));
    for (let n = 0; n < 480; n++) probe.step();
    let landing = 0;
    for (let n = 0; n < 480 && landing === 0; n++) {
      probe.input.jump = n < 3;
      probe.step();
      if (n > 40 && probe.player.ball.grounded) landing = n;
    }
    expect(landing).toBeGreaterThan(60);

    // Press again a few steps early. The second push has to cancel the fall
    // first, so it is a smaller hop, but it does happen.
    const early = landing - 6;
    const single = play(jump);
    const chained = play((input, n) => (input.jump = n < 3 || (n >= early && n < early + 3)));
    expect(chained.airSteps).toBeGreaterThan(single.airSteps + 20);
  });

  it('does nothing while anchored', () => {
    const trace = play((input, n) => {
      input.anchor = true;
      input.jump = n > 200 && n < 204;
    });
    // It may lose contact for a step or two as it settles; it never takes off.
    expect(trace.airSteps).toBeLessThan(5);
    expect(trace.rise).toBeLessThan(0.3);
  });
});

describe('landing', () => {
  it('hits the floor harder after a dive than after a plain fall', () => {
    const plain = play(jump);
    const dived = play((input, n) => {
      input.jump = n < 3;
      input.stomp = n > 70 && n < 75;
    });
    expect(dived.plunge).toBeLessThan(plain.plunge - 3);
    expect(dived.peakEnergy).toBeGreaterThan(plain.peakEnergy * 1.5);
  });

  it('dives only once per jump', () => {
    const once = play((input, n) => {
      input.jump = n < 3;
      input.stomp = n > 50 && n < 54;
    });
    const twice = play((input, n) => {
      input.jump = n < 3;
      input.stomp = (n > 50 && n < 54) || (n > 58 && n < 62);
    });
    expect(twice.plunge).toBeCloseTo(once.plunge, 3);
  });

  it('never lets the ball sink more than a fraction of its radius into the surface', () => {
    const hardest = play((input, n) => {
      input.jump = n < 3;
      input.stomp = n > 70 && n < 75;
    });
    expect(hardest.deepest).toBeLessThan(PLAYER.radius * 0.3);
  });
});

describe('stomping', () => {
  it('charges up over the charge time and empties on release', () => {
    const sim = new Simulation(drumLayout(THE_DRUM));
    for (let n = 0; n < 240; n++) sim.step();

    sim.input.stomp = true;
    for (let n = 0; n < 60; n++) sim.step();
    expect(sim.player.charge).toBeCloseTo(0.5 / PLAYER.chargeTime, 2);
    for (let n = 0; n < 120; n++) sim.step();
    expect(sim.player.charge).toBe(1);

    sim.input.stomp = false;
    sim.step();
    expect(sim.player.charge).toBe(0);
  });

  it('hits harder the longer it is charged', () => {
    const tap = play(stompFor(3));
    const half = play(stompFor(60));
    const full = play(stompFor(125));

    expect(tap.waveSpeed).toBeGreaterThan(play(idle).waveSpeed * 2);
    expect(half.waveSpeed).toBeGreaterThan(tap.waveSpeed * 1.5);
    expect(full.waveSpeed).toBeGreaterThan(half.waveSpeed * 1.4);
    expect(full.peakEnergy).toBeGreaterThan(tap.peakEnergy * 4);
  });

  it('drives the ball down by its impulse and nothing else', () => {
    const sim = new Simulation(drumLayout(THE_DRUM));
    for (let n = 0; n < 480; n++) sim.step();
    sim.input.stomp = true;
    for (let n = 0; n < 130; n++) sim.step();
    const before = sim.player.ball.vy;
    const membraneBefore = sim.membrane.momentum();

    sim.input.stomp = false;
    sim.player.update(sim.input, sim.membrane, SIM_DT);

    // The kick lands on the ball; the membrane has not been touched yet.
    expect(sim.player.ball.vy - before).toBeCloseTo(-PLAYER.slamImpulse.max / PLAYER.mass, 3);
    expect(sim.membrane.momentum()).toBe(membraneBefore);
  });

  it('slows the ball while charging', () => {
    const sim = new Simulation(drumLayout(THE_DRUM));
    for (let n = 0; n < 240; n++) sim.step();
    sim.input.moveX = 1;
    sim.input.stomp = true;
    for (let n = 0; n < 150; n++) sim.step();
    expect(sim.player.ball.speed).toBeLessThan(PLAYER.speed * PLAYER.chargingSlowdown * 1.2);
  });

  it('is a stronger single wave than a jump', () => {
    expect(play(stompFor(125)).waveSpeed).toBeGreaterThan(play(jump).waveSpeed);
  });
});

/** Lets the anchor be held for as long as a test needs. */
function freeAnchor<T>(body: () => T): T {
  const drain = PLAYER.anchorDrain;
  PLAYER.anchorDrain = 0;
  try {
    return body();
  } finally {
    PLAYER.anchorDrain = drain;
  }
}

describe('anchoring', () => {
  it('makes the ball heavier and its dent deeper', () => {
    const light = play(idle, 12);
    const heavy = freeAnchor(() => play((input) => (input.anchor = true), 12));

    expect(heavy.sim.player.ball.mass).toBe(PLAYER.anchoredMass);
    const sample = createSurfaceSample();
    const lightDent = light.sim.membrane.sample(0, 0, sample).height;
    const heavyDent = heavy.sim.membrane.sample(0, 0, sample).height;
    const ratio = PLAYER.anchoredMass / PLAYER.mass;
    expect(heavyDent / lightDent).toBeGreaterThan(ratio * 0.85);
    expect(heavyDent / lightDent).toBeLessThan(ratio * 1.15);
  });

  it('slows the ball down', () => {
    const { sim } = play((input) => {
      input.anchor = true;
      input.moveZ = 1;
    }, 3);
    expect(sim.player.ball.speed).toBeLessThan(PLAYER.anchoredSpeed * 1.15);
    expect(sim.player.ball.speed).toBeGreaterThan(PLAYER.anchoredSpeed * 0.6);
  });

  it('wears off when the key is released', () => {
    const { sim } = play((input, n) => (input.anchor = n < 200));
    expect(sim.player.anchored).toBe(false);
    expect(sim.player.ball.mass).toBe(PLAYER.mass);
  });

  it('cannot be switched on in mid-air', () => {
    const { sim } = play((input, n) => {
      input.jump = n < 3;
      input.anchor = n > 40 && n < 80;
    }, 0.6);
    expect(sim.player.ball.grounded).toBe(false);
    expect(sim.player.ball.mass).toBe(PLAYER.mass);
  });

  it('does not make a stomp any stronger', () => {
    const plain = play(stompFor(125));
    const anchored = play((input, n) => {
      input.anchor = true;
      input.stomp = n > 240 && n < 365;
    }, 6);
    expect(anchored.waveSpeed).toBeLessThan(plain.waveSpeed);
  });
});

describe('energy', () => {
  function settled(): Simulation {
    const sim = new Simulation(drumLayout(THE_DRUM));
    for (let n = 0; n < 240; n++) sim.step();
    return sim;
  }

  function stomp(sim: Simulation, holdSteps: number): void {
    sim.input.stomp = true;
    for (let n = 0; n < holdSteps; n++) sim.step();
    sim.input.stomp = false;
    sim.step();
  }

  it('starts full', () => {
    expect(settled().player.energy).toBe(1);
  });

  it('is spent by a stomp, more for a longer charge', () => {
    const tap = settled();
    stomp(tap, 2);
    const full = settled();
    stomp(full, 130);

    expect(tap.player.energy).toBeLessThan(1 - PLAYER.stompBase + 0.02);
    expect(tap.player.energy).toBeGreaterThan(1 - PLAYER.stompBase - 0.05);
    expect(full.player.energy).toBeCloseTo(1 - PLAYER.stompBase - PLAYER.stompPerCharge, 2);
  });

  it('comes back over time', () => {
    const sim = settled();
    stomp(sim, 130);
    const spent = sim.player.energy;
    for (let n = 0; n < 120; n++) sim.step();
    expect(sim.player.energy).toBeCloseTo(spent + PLAYER.energyRegen, 2);

    for (let n = 0; n < 120 * 5; n++) sim.step();
    expect(sim.player.energy).toBe(1);
  });

  it('caps the charge at what is left to pay for it', () => {
    const sim = settled();
    stomp(sim, 130);
    // Straight into a second stomp with only part of the reserve left.
    sim.input.stomp = true;
    for (let n = 0; n < 130; n++) sim.step();

    const affordable = (sim.player.energy - PLAYER.stompBase) / PLAYER.stompPerCharge;
    expect(sim.player.charge).toBeLessThan(0.4);
    expect(sim.player.charge).toBeCloseTo(affordable, 5);
  });

  it('refuses a stomp when there is not enough for even a tap', () => {
    const sim = settled();
    sim.player.energy = PLAYER.stompBase / 2;
    const before = sim.player.ball.vy;
    sim.input.stomp = true;
    for (let n = 0; n < 5; n++) sim.step();

    expect(sim.player.charge).toBe(0);
    sim.input.stomp = false;
    sim.step();
    expect(sim.player.ball.vy).toBeGreaterThan(before - 0.5);
  });

  it('is spent by a dive, and a dive needs enough of it', () => {
    const dive = (energy: number) => {
      const sim = settled();
      sim.player.energy = energy;
      let plunge = 0;
      let lowest = energy;
      for (let n = 0; n < 150; n++) {
        sim.input.jump = n < 3;
        // Early in the jump, before much energy has trickled back.
        sim.input.stomp = n > 25 && n < 29;
        sim.step();
        plunge = Math.min(plunge, sim.player.ball.vy);
        lowest = Math.min(lowest, sim.player.energy);
      }
      return { plunge, lowest };
    };

    const able = dive(1);
    const empty = dive(0);
    expect(able.plunge).toBeLessThan(-PLAYER.diveSpeed);
    expect(able.lowest).toBeCloseTo(1 - PLAYER.diveCost, 2);
    // With nothing in reserve the press is ignored and the ball just falls.
    expect(empty.plunge).toBeGreaterThan(-PLAYER.diveSpeed);
  });

  it('drains while anchored and drops the anchor when it runs out', () => {
    const sim = settled();
    sim.input.anchor = true;
    for (let n = 0; n < 120; n++) sim.step();
    expect(sim.player.anchored).toBe(true);
    expect(sim.player.energy).toBeCloseTo(1 - PLAYER.anchorDrain, 1);

    let lowest = 1;
    for (let n = 0; n < 120 * 4 && sim.player.anchored; n++) {
      sim.step();
      lowest = Math.min(lowest, sim.player.energy);
    }
    expect(lowest).toBeLessThan(1e-6);
    expect(sim.player.anchored).toBe(false);
    expect(sim.player.ball.mass).toBe(PLAYER.mass);
  });

  it('does not re-anchor until the key has been let go', () => {
    const sim = settled();
    sim.input.anchor = true;
    for (let n = 0; n < 120 * 6; n++) sim.step();
    expect(sim.player.anchored).toBe(false);
    // Still holding: energy trickles back but the anchor stays up.
    expect(sim.player.energy).toBeGreaterThan(0.2);

    sim.input.anchor = false;
    sim.step();
    sim.input.anchor = true;
    for (let n = 0; n < 10; n++) sim.step();
    expect(sim.player.anchored).toBe(true);
  });

  it('is refilled when the ball is put back on the arena', () => {
    const sim = settled();
    stomp(sim, 130);
    sim.reset();
    expect(sim.player.energy).toBe(1);
  });
});

describe('what counts as an attack', () => {
  /** Steps on which the ball reported having made an attack. */
  function attacks(script: Script, seconds = 3): number {
    const sim = new Simulation(drumLayout(THE_DRUM));
    for (let n = 0; n < 240; n++) sim.step();
    let count = 0;
    for (let n = 0; n < Math.round(seconds / SIM_DT); n++) {
      script(sim.input, n);
      sim.step();
      if (sim.player.madeWave) count++;
    }
    return count;
  }

  it('a stomp is one', () => {
    expect(attacks(stompFor(60))).toBe(1);
  });

  it('a jump is not, and neither is landing from it', () => {
    expect(attacks(jump)).toBe(0);
  });

  it('landing from a dive is one', () => {
    expect(
      attacks((input, n) => {
        input.jump = n < 3;
        input.stomp = n > 50 && n < 54;
      }),
    ).toBe(1);
  });

  it('a jump still shakes the floor', () => {
    expect(play(jump).waveSpeed).toBeGreaterThan(play(idle).waveSpeed * 4);
  });
});

describe('everything together', () => {
  it('stays stable through a long run of jumps, dives, stomps and anchoring', () => {
    const trace = play((input, n) => {
      const beat = n % 360;
      input.moveX = Math.cos(n / 150) * 0.6;
      input.moveZ = Math.sin(n / 150) * 0.6;
      input.jump = beat < 3;
      input.stomp = (beat > 60 && beat < 64) || (beat > 150 && beat < 250);
      input.anchor = beat > 280 && beat < 340;
    }, 45);

    expect(trace.sim.falls).toBe(0);
    expect(trace.rise).toBeLessThan(5);
    expect(trace.sink).toBeGreaterThan(-3);
    expect(trace.deepest).toBeLessThan(PLAYER.radius * 0.4);
    expect(trace.sim.membrane.peakHeight()).toBeLessThan(3);
    expect(Number.isFinite(trace.sim.membrane.energy().total)).toBe(true);
  });

  it('is repeatable', () => {
    const script: Script = (input, n) => {
      input.moveX = n % 200 < 100 ? 1 : -1;
      input.jump = n % 150 < 3;
      input.stomp = n % 150 > 60 && n % 150 < 110;
    };
    const a = play(script, 6).sim;
    const b = play(script, 6).sim;
    expect(a.player.ball.x).toBe(b.player.ball.x);
    expect(a.player.ball.y).toBe(b.player.ball.y);
    expect(a.membrane.energy().total).toBe(b.membrane.energy().total);
  });
});
