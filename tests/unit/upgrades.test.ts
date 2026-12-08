import { describe, expect, it } from 'vitest';
import { THE_DRUM } from '../../src/sim/arenas';
import { SIM_DT } from '../../src/sim/constants';
import { DIFFICULTY, Director, POINTS, RULES } from '../../src/sim/director';
import { drumLayout } from '../../src/sim/layout';
import { PLAYER } from '../../src/sim/player';
import type { Round } from '../../src/sim/rounds';
import { Simulation } from '../../src/sim/simulation';
import {
  ECHO_DELAY,
  UPGRADES,
  boostsFor,
  noLevels,
  offerUpgrades,
  type UpgradeId,
} from '../../src/sim/upgrades';

const ROUNDS: Round[] = [
  { title: 'one', arrivals: [{ after: 0, kind: 'roller', count: 2, every: 0.2 }] },
  { title: 'two', arrivals: [{ after: 0, kind: 'brute', count: 1, every: 1 }] },
  { title: 'three', arrivals: [{ after: 0, kind: 'roller', count: 1, every: 1 }] },
];

function game(rounds: Round[] = ROUNDS) {
  const sim = new Simulation(drumLayout(THE_DRUM));
  const director = new Director(rounds);
  sim.director = director;
  return { sim, director };
}

function run(sim: Simulation, seconds: number, eachStep?: (n: number) => void): void {
  for (let n = 0; n < Math.round(seconds / SIM_DT); n++) {
    eachStep?.(n);
    sim.step();
  }
}

/** Starts a game and breaks everything in the current round, stopping at the upgrade choice. */
function clearRound(sim: Simulation, director: Director): void {
  if (director.phase === 'ready') director.start();
  for (let n = 0; n < 6000 && director.phase !== 'upgrade' && !director.over; n++) {
    for (const enemy of sim.enemies) enemy.broken = true;
    sim.step();
  }
}

/** A simulation whose player has the given upgrades. */
function withUpgrades(taken: Partial<Record<UpgradeId, number>>): Simulation {
  const sim = new Simulation(drumLayout(THE_DRUM));
  sim.player.boosts = boostsFor({ ...noLevels(), ...taken });
  run(sim, 2);
  return sim;
}

function stomp(sim: Simulation, holdSteps: number): void {
  sim.input.stomp = true;
  for (let n = 0; n < holdSteps; n++) sim.step();
  sim.input.stomp = false;
  sim.step();
}

describe('the upgrade list', () => {
  it('changes nothing when none are taken', () => {
    expect(boostsFor(noLevels())).toEqual({
      echoes: 0,
      slam: 1,
      regen: 1,
      chargeTime: 1,
      stagger: 1,
      anchorDrain: 1,
      jump: 1,
      diveCost: 1,
    });
  });

  it('offers three different upgrades', () => {
    let seed = 0.13;
    const random = () => (seed = (seed * 7.31 + 0.17) % 1);
    for (let n = 0; n < 50; n++) {
      const offer = offerUpgrades(noLevels(), random);
      expect(offer).toHaveLength(3);
      expect(new Set(offer).size).toBe(3);
    }
  });

  it('never offers one that is already at its limit', () => {
    const levels = noLevels();
    for (const upgrade of UPGRADES) levels[upgrade.id] = upgrade.max;
    levels.reserves = 0;
    expect(offerUpgrades(levels, () => 0.5)).toEqual(['reserves']);

    levels.reserves = 3;
    expect(offerUpgrades(levels, () => 0.5)).toEqual([]);
  });
});

describe('what each upgrade does', () => {
  it('Echo repeats a stomp, weaker, a moment later', () => {
    const count = (echoes: number) => {
      const sim = withUpgrades({ echo: echoes });
      sim.drainEvents();
      stomp(sim, 125);
      run(sim, ECHO_DELAY * echoes + 0.5);
      return sim.drainEvents().filter((event) => event.type === 'slam');
    };

    expect(count(0)).toHaveLength(1);
    const slams = count(1);
    expect(slams).toHaveLength(2);
    if (slams[0].type === 'slam' && slams[1].type === 'slam') {
      expect(slams[1].strength).toBeCloseTo(slams[0].strength * 0.6, 5);
    }
    expect(count(2)).toHaveLength(3);
  });

  it('an echo costs no energy and counts as an attack', () => {
    const sim = withUpgrades({ echo: 1 });
    stomp(sim, 125);
    const afterStomp = sim.player.energy;
    let attacks = 0;
    for (let n = 0; n < Math.round((ECHO_DELAY + 0.3) / SIM_DT); n++) {
      sim.step();
      if (sim.player.madeWave) attacks++;
    }
    expect(attacks).toBe(1);
    expect(sim.player.energy).toBeGreaterThan(afterStomp);
  });

  it('Heavy Heel makes a stomp kick harder', () => {
    const kick = (level: number) => {
      const sim = withUpgrades({ heavyHeel: level });
      sim.input.stomp = true;
      for (let n = 0; n < 130; n++) sim.step();
      const before = sim.player.ball.vy;
      sim.input.stomp = false;
      sim.player.update(sim.input, sim.membrane, SIM_DT);
      return before - sim.player.ball.vy;
    };
    expect(kick(1) / kick(0)).toBeCloseTo(1.15, 3);
    expect(kick(2) / kick(0)).toBeCloseTo(1.15 * 1.15, 3);
  });

  it('Deep Reserves refills energy faster', () => {
    const refill = (level: number) => {
      const sim = withUpgrades({ reserves: level });
      sim.player.energy = 0.1;
      run(sim, 1);
      return sim.player.energy - 0.1;
    };
    expect(refill(2) / refill(0)).toBeCloseTo(1.6, 2);
  });

  it('Quick Charge fills the charge sooner', () => {
    const charge = (level: number) => {
      const sim = withUpgrades({ quickCharge: level });
      sim.input.stomp = true;
      run(sim, 0.4);
      return sim.player.charge;
    };
    expect(charge(1) / charge(0)).toBeCloseTo(1.25, 2);
  });

  it('Iron Grip shortens the loss of grip after a ram', () => {
    const staggered = (level: number) => {
      const sim = withUpgrades({ ironGrip: level });
      sim.player.stagger(1);
      let steps = 0;
      run(sim, 1.5, () => (steps += sim.player.staggered ? 1 : 0));
      return steps;
    };
    expect(staggered(1) / staggered(0)).toBeCloseTo(0.65, 1);
  });

  it('Ballast makes anchoring cheaper', () => {
    const spent = (level: number) => {
      const sim = withUpgrades({ ballast: level });
      sim.input.anchor = true;
      run(sim, 1);
      return 1 - sim.player.energy;
    };
    expect(spent(1) / spent(0)).toBeCloseTo(0.6, 1);
  });

  it('Featherfall jumps higher and dives for free', () => {
    const flight = (level: number) => {
      const sim = withUpgrades({ featherfall: level });
      const rest = sim.player.ball.y;
      let highest = 0;
      let lowest = 1;
      run(sim, 1.2, (n) => {
        sim.input.jump = n < 3;
        sim.input.stomp = n > 40 && n < 44;
        highest = Math.max(highest, sim.player.ball.y - rest);
        lowest = Math.min(lowest, sim.player.energy);
      });
      return { highest, lowest };
    };
    const plain = flight(0);
    const light = flight(1);
    expect(light.highest).toBeGreaterThan(plain.highest * 1.1);
    expect(plain.lowest).toBeCloseTo(1 - PLAYER.diveCost, 2);
    expect(light.lowest).toBe(1);
  });
});

describe('choosing upgrades between rounds', () => {
  it('offers a choice once a round is cleared', () => {
    const { sim, director } = game();
    clearRound(sim, director);
    expect(director.phase).toBe('upgrade');
    expect(director.choices).toHaveLength(3);
    expect(sim.enemies).toHaveLength(0);
  });

  it('waits for the player, however long that takes', () => {
    const { sim, director } = game();
    clearRound(sim, director);
    run(sim, 20);
    expect(director.phase).toBe('upgrade');
    expect(director.round).toBe(0);
  });

  it('applies the chosen upgrade and starts the next round', () => {
    const { sim, director } = game();
    clearRound(sim, director);
    const picked = director.choices[1];

    expect(director.choose(1)).toBe(true);
    expect(director.levels[picked]).toBe(1);
    expect(director.round).toBe(1);
    expect(director.phase).toBe('intro');
    expect(director.choices).toEqual([]);

    sim.step();
    expect(sim.player.boosts).toEqual(boostsFor(director.levels));
  });

  it('refuses a choice that is not on offer', () => {
    const { sim, director } = game();
    expect(director.choose(0)).toBe(false);
    clearRound(sim, director);
    expect(director.choose(7)).toBe(false);
    expect(director.choose(-1)).toBe(false);
    expect(director.phase).toBe('upgrade');
  });

  it('gives a life for Second Wind', () => {
    const { sim, director } = game();
    clearRound(sim, director);
    director.choices = ['secondWind'];
    director.choose(0);
    expect(director.lives).toBe(RULES.lives + 1);
  });

  it('offers nothing after the final round', () => {
    const { sim, director } = game([ROUNDS[0]]);
    clearRound(sim, director);
    expect(director.phase).toBe('won');
  });

  it('offers the same upgrades in the same game', () => {
    const offers = () => {
      const { sim, director } = game();
      clearRound(sim, director);
      const first = [...director.choices];
      director.choose(0);
      clearRound(sim, director);
      return [first, [...director.choices]];
    };
    expect(offers()).toEqual(offers());
  });

  it('starts a new game with no upgrades', () => {
    const { sim, director } = game();
    clearRound(sim, director);
    director.choose(0);
    sim.reset();
    director.start();
    sim.step();
    expect(director.levels).toEqual(noLevels());
    expect(sim.player.boosts).toEqual(boostsFor(noLevels()));
  });
});

describe('score', () => {
  it('starts at zero and scores each enemy by kind', () => {
    const { sim, director } = game();
    director.start();
    expect(director.score).toBe(0);
    run(sim, RULES.introTime + 0.1);
    sim.enemies[0].broken = true;
    sim.step();
    expect(director.score).toBe(POINTS.enemy.roller);
  });

  it('pays more for a ring-out than for breaking', () => {
    const { director } = game();
    director.phase = 'fight';
    director.enemyDown('brute', false);
    const broken = director.score;
    director.enemyDown('brute', true);
    expect(director.score - broken).toBe(POINTS.enemy.brute * POINTS.ringOutBonus);
  });

  it('adds a bonus for each round cleared, bigger for later rounds', () => {
    const { sim, director } = game();
    clearRound(sim, director);
    const afterOne = director.score;
    expect(afterOne).toBe(2 * POINTS.enemy.roller + POINTS.round);

    director.choose(0);
    clearRound(sim, director);
    expect(director.score - afterOne).toBe(POINTS.enemy.brute + POINTS.round * 2);
  });

  it('adds a bonus for lives left on winning', () => {
    const { sim, director } = game([ROUNDS[0]]);
    clearRound(sim, director);
    expect(director.phase).toBe('won');
    expect(director.score).toBe(2 * POINTS.enemy.roller + POINTS.round + POINTS.life * RULES.lives);
  });

  it('scores nothing for enemies outside a fight', () => {
    const { sim, director } = game();
    sim.spawn('roller', 5, 0).broken = true;
    sim.step();
    expect(director.score).toBe(0);
  });

  it('is worth more on hard and less on easy', () => {
    const score = (difficulty: 'easy' | 'normal' | 'hard') => {
      const { sim, director } = game();
      director.difficulty = difficulty;
      director.start();
      run(sim, RULES.introTime + 0.1);
      sim.enemies[0].broken = true;
      sim.step();
      return director.score;
    };
    expect(score('easy')).toBe(POINTS.enemy.roller * DIFFICULTY.easy.points);
    expect(score('hard')).toBe(POINTS.enemy.roller * DIFFICULTY.hard.points);
    expect(score('easy')).toBeLessThan(score('normal'));
  });

  it('goes back to zero for a new game', () => {
    const { sim, director } = game();
    clearRound(sim, director);
    expect(director.score).toBeGreaterThan(0);
    sim.reset();
    expect(director.score).toBe(0);
  });
});
