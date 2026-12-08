import { describe, expect, it } from 'vitest';
import { THE_DRUM } from '../../src/sim/arenas';
import { DIFFICULTY, Director, RULES } from '../../src/sim/director';
import { hardened } from '../../src/sim/enemy';
import { ROLLER } from '../../src/sim/kinds';
import { drumLayout } from '../../src/sim/layout';
import { ROUNDS, type Round } from '../../src/sim/rounds';
import { Simulation } from '../../src/sim/simulation';
import { run, unbreakable } from './enemyHelpers';

const TWO_ROUNDS: Round[] = [
  { title: 'one', arrivals: [{ after: 0, kind: 'roller', count: 2, every: 0.5 }] },
  {
    title: 'two',
    arrivals: [
      { after: 0, kind: 'hopper', count: 1, every: 1 },
      { after: 1, kind: 'roller', count: 1, every: 1 },
    ],
  },
];

function game(rounds: readonly Round[] = TWO_ROUNDS): { sim: Simulation; director: Director } {
  const sim = new Simulation(drumLayout(THE_DRUM));
  const director = new Director(rounds);
  sim.director = director;
  return { sim, director };
}

/** Breaks every enemy on the arena, as a perfect stomp would. */
function breakAll(sim: Simulation): void {
  for (const enemy of sim.enemies) enemy.broken = true;
  sim.step();
}

/** Throws the player off the arena and waits for the fall to register. */
function dropPlayer(sim: Simulation): void {
  const falls = sim.falls;
  sim.player.ball.place(40, 0, 0);
  for (let n = 0; n < 600 && sim.falls === falls; n++) sim.step();
}

describe('rounds', () => {
  it('does nothing until the game is started', () => {
    const { sim, director } = game();
    run(sim, 5);
    expect(director.phase).toBe('ready');
    expect(sim.enemies).toHaveLength(0);
  });

  it('announces a round before its enemies arrive', () => {
    const { sim, director } = game();
    director.start();
    run(sim, RULES.introTime - 0.2);
    expect(director.phase).toBe('intro');
    expect(sim.enemies).toHaveLength(0);

    run(sim, 0.4);
    expect(director.phase).toBe('fight');
    expect(sim.enemies).toHaveLength(1);
  });

  it('brings enemies in on schedule', () => {
    unbreakable(() => {
      const { sim, director } = game();
      director.start();
      run(sim, RULES.introTime + 0.1);
      expect(sim.enemies).toHaveLength(1);
      expect(director.waiting).toBe(1);

      run(sim, 0.5);
      expect(sim.enemies).toHaveLength(2);
      expect(director.waiting).toBe(0);
    });
  });

  it('is cleared only when every enemy has arrived and gone', () => {
    const { sim, director } = game();
    director.start();
    run(sim, RULES.introTime + 0.1);

    breakAll(sim);
    // One is down but another is still due.
    expect(director.phase).toBe('fight');

    run(sim, 0.6);
    breakAll(sim);
    sim.step();
    expect(director.phase).toBe('cleared');
  });

  it('moves on to the next round after a pause', () => {
    const { sim, director } = game();
    director.start();
    run(sim, RULES.introTime + 0.7);
    breakAll(sim);
    sim.step();
    expect(director.phase).toBe('cleared');

    run(sim, RULES.clearedTime + 0.1);
    expect(director.phase).toBe('upgrade');
    expect(director.choose(0)).toBe(true);
    expect(director.round).toBe(1);
    expect(director.phase).toBe('intro');

    run(sim, RULES.introTime + 0.1);
    expect(sim.enemies.map((enemy) => enemy.kind)).toEqual(['hopper']);
  });

  it('is won when the last round is cleared', () => {
    const { sim, director } = game();
    director.start();
    for (let round = 0; round < TWO_ROUNDS.length; round++) {
      // Keep breaking whatever turns up until the round gives out.
      for (let n = 0; n < 4000 && director.round === round && !director.over; n++) {
        for (const enemy of sim.enemies) enemy.broken = true;
        if (director.phase === 'upgrade') director.choose(0);
        sim.step();
      }
    }
    expect(director.phase).toBe('won');
    expect(director.over).toBe(true);
    expect(sim.shattered).toBe(4);
  });

  it('never has more than the limit alive at once', () => {
    unbreakable(() => {
      const crowd: Round[] = [
        { title: 'crowd', arrivals: [{ after: 0, kind: 'roller', count: 14, every: 0.05 }] },
      ];
      const { sim, director } = game(crowd);
      sim.input.anchor = true;
      director.start();
      let most = 0;
      run(sim, RULES.introTime + 3, () => (most = Math.max(most, sim.enemies.length)));

      expect(most).toBe(RULES.mostAlive);
      expect(director.waiting).toBe(14 - RULES.mostAlive);
    });
  });

  it('drops enemies in away from the player', () => {
    const { sim, director } = game([
      { title: 'ring', arrivals: [{ after: 0, kind: 'roller', count: 6, every: 0.1 }] },
    ]);
    // Park the player out near where enemies arrive.
    sim.player.ball.place(RULES.spawnRing - 1, 0.6, 0);
    sim.input.anchor = true;
    director.start();

    const seen = new Set<object>();
    let nearest = Infinity;
    run(sim, RULES.introTime + 1, () => {
      for (const enemy of sim.enemies) {
        if (seen.has(enemy)) continue;
        seen.add(enemy);
        nearest = Math.min(
          nearest,
          Math.hypot(enemy.ball.x - sim.player.ball.x, enemy.ball.z - sim.player.ball.z),
        );
      }
    });

    expect(seen.size).toBe(6);
    expect(nearest).toBeGreaterThanOrEqual(RULES.spawnClearance - 0.5);
  });
});

describe('difficulty', () => {
  it('raises the threat from the first round to the last', () => {
    const { director } = game(ROUNDS);
    expect(director.threat).toBeCloseTo(DIFFICULTY.normal.base, 6);
    director.round = ROUNDS.length - 1;
    expect(director.threat).toBeCloseTo(DIFFICULTY.normal.base + DIFFICULTY.normal.growth, 6);
  });

  it('is harder on hard and gentler on easy, at every round', () => {
    for (const round of [0, 9, 19]) {
      const threat = (difficulty: 'easy' | 'normal' | 'hard') => {
        const { director } = game(ROUNDS);
        director.difficulty = difficulty;
        director.round = round;
        return director.threat;
      };
      expect(threat('easy')).toBeLessThan(threat('normal'));
      expect(threat('normal')).toBeLessThan(threat('hard'));
    }
  });

  it('gives more lives on easy', () => {
    const { director } = game();
    director.difficulty = 'easy';
    director.start();
    expect(director.lives).toBe(DIFFICULTY.easy.lives);
    expect(DIFFICULTY.easy.lives).toBeGreaterThan(DIFFICULTY.normal.lives);
  });

  it('makes later enemies quicker and tougher than earlier ones', () => {
    const late = hardened(ROLLER, 1);
    expect(late.speed).toBeGreaterThan(ROLLER.speed);
    expect(late.ramSpeed).toBeGreaterThan(ROLLER.ramSpeed);
    expect(late.ramWindup).toBeLessThan(ROLLER.ramWindup);
    expect(late.breakingLoad).toBeGreaterThan(ROLLER.breakingLoad);
    // Hardening hands back a copy; the standard tuning is untouched.
    expect(hardened(ROLLER, 0)).toBe(ROLLER);
    expect(late).not.toBe(ROLLER);
  });

  it('spawns enemies at the threat of the round they belong to', () => {
    unbreakable(() => {
      const { sim, director } = game(ROUNDS);
      director.round = 15;
      director.phase = 'intro';
      run(sim, RULES.introTime + 0.2);
      expect(sim.enemies.length).toBeGreaterThan(0);
      expect(sim.enemies[0].tuning.speed).toBeGreaterThan(ROLLER.speed * 1.2);
    });
  });

  it('finds the boss while one is on the arena', () => {
    const { sim, director } = game();
    expect(director.boss(sim)).toBeNull();
    sim.spawn('roller', 5, 0);
    expect(director.boss(sim)).toBeNull();
    const warden = sim.spawn('warden', -5, 0);
    expect(director.boss(sim)).toBe(warden);
  });
});

describe('lives', () => {
  it('costs a life to fall off during a round, and puts the player back', () => {
    const { sim, director } = game();
    director.start();
    run(sim, RULES.introTime + 0.1);

    dropPlayer(sim);

    expect(director.lives).toBe(RULES.lives - 1);
    expect(director.phase).toBe('fight');
    expect(Math.hypot(sim.player.ball.x, sim.player.ball.z)).toBeLessThan(1);
    expect(sim.player.shielded).toBe(true);
  });

  it('costs nothing to fall off before the game has started', () => {
    const { sim, director } = game();
    dropPlayer(sim);
    expect(director.lives).toBe(RULES.lives);
    expect(director.phase).toBe('ready');
  });

  it('is lost when the last life goes', () => {
    const { sim, director } = game();
    director.start();
    run(sim, RULES.introTime + 0.1);
    for (let life = 0; life < RULES.lives; life++) dropPlayer(sim);

    expect(director.lives).toBe(0);
    expect(director.phase).toBe('lost');
    expect(director.over).toBe(true);
  });

  it('takes the ball out of play once lost', () => {
    const { sim, director } = game();
    director.start();
    run(sim, RULES.introTime + 0.1);
    for (let life = 0; life < RULES.lives; life++) dropPlayer(sim);

    const falls = sim.falls;
    sim.input.moveX = 1;
    sim.input.jump = true;
    run(sim, 3);

    expect(sim.falls).toBe(falls);
    expect(sim.player.ball.y).toBeLessThan(-5);
    expect(director.phase).toBe('lost');
  });

  it('stops sending enemies once lost', () => {
    unbreakable(() => {
      const { sim, director } = game();
      director.start();
      run(sim, RULES.introTime + 0.1);
      for (let life = 0; life < RULES.lives; life++) dropPlayer(sim);
      const waiting = director.waiting;
      run(sim, 3);
      expect(director.waiting).toBe(waiting);
    });
  });

  it('starts afresh after a reset', () => {
    const { sim, director } = game();
    director.start();
    run(sim, RULES.introTime + 0.1);
    for (let life = 0; life < RULES.lives; life++) dropPlayer(sim);

    sim.reset();

    expect(director.phase).toBe('ready');
    expect(director.lives).toBe(RULES.lives);
    expect(director.round).toBe(0);
    expect(sim.enemies).toHaveLength(0);
    run(sim, 1);
    expect(sim.player.ball.grounded).toBe(true);

    director.start();
    run(sim, RULES.introTime + 0.1);
    expect(sim.enemies).toHaveLength(1);
  });
});

describe('the campaign', () => {
  it('has twenty rounds that open with Rollers only', () => {
    expect(ROUNDS).toHaveLength(20);
    expect(ROUNDS[0].arrivals.every((arrival) => arrival.kind === 'roller')).toBe(true);
  });

  it('puts a boss at round ten and another at round twenty, and nowhere else', () => {
    const bossRounds = ROUNDS.map((round, index) => (round.boss ? index + 1 : 0)).filter(Boolean);
    expect(bossRounds).toEqual([10, 20]);
    expect(ROUNDS[9].arrivals[0].kind).toBe('warden');
    expect(ROUNDS[19].arrivals[0].kind).toBe('tyrant');
    // Bosses appear only in their own rounds.
    for (const [index, round] of ROUNDS.entries()) {
      const bosses = round.arrivals.filter((a) => a.kind === 'warden' || a.kind === 'tyrant');
      expect(bosses.length).toBe(index === 9 || index === 19 ? 1 : 0);
    }
  });

  it('introduces each enemy kind before mixing it with others', () => {
    const firstSeen = (kind: string) =>
      ROUNDS.findIndex((round) => round.arrivals.some((arrival) => arrival.kind === kind));
    expect(firstSeen('roller')).toBe(0);
    expect(firstSeen('hopper')).toBe(2);
    expect(firstSeen('brute')).toBe(4);
  });

  it('gets bigger as it goes', () => {
    const size = (round: Round) => round.arrivals.reduce((sum, a) => sum + a.count, 0);
    expect(size(ROUNDS[18])).toBeGreaterThan(size(ROUNDS[0]) * 5);
    for (const round of ROUNDS) {
      expect(size(round)).toBeGreaterThan(0);
      expect(round.title.length).toBeGreaterThan(0);
    }
  });

  it('refuses to run with no rounds', () => {
    expect(() => new Director([])).toThrow();
  });

  it('stays stable through a long, busy fight', () => {
    const { sim, director } = game(ROUNDS.slice(12));
    director.start();
    run(sim, 60, (n) => {
      if (director.phase === 'upgrade') director.choose(0);
      const beat = n % 300;
      sim.input.moveX = Math.cos(n / 170);
      sim.input.moveZ = Math.sin(n / 110);
      sim.input.jump = beat < 3;
      sim.input.stomp = beat > 120 && beat < 240;
    });

    expect(sim.membrane.peakHeight()).toBeLessThan(3);
    expect(Number.isFinite(sim.membrane.energy().total)).toBe(true);
    expect(sim.enemies.length).toBeLessThanOrEqual(RULES.mostAlive);
    expect(sim.shattered + sim.ringOuts).toBeGreaterThan(3);
    for (const enemy of sim.enemies) expect(Number.isFinite(enemy.ball.y)).toBe(true);
  });

  it('plays out the same way twice', () => {
    const outcome = () => {
      const { sim, director } = game(ROUNDS);
      director.start();
      run(sim, 25, (n) => {
        if (director.phase === 'upgrade') director.choose(0);
        sim.input.moveX = n % 240 < 120 ? 0.7 : -0.7;
        sim.input.stomp = n % 260 > 130;
      });
      return {
        x: sim.player.ball.x,
        round: director.round,
        lives: director.lives,
        shattered: sim.shattered,
        ringOuts: sim.ringOuts,
        enemies: sim.enemies.map((enemy) => enemy.ball.x),
      };
    };
    expect(outcome()).toEqual(outcome());
  });
});
