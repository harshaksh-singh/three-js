import { describe, expect, it } from 'vitest';
import { THE_DRUM } from '../../src/sim/arenas';
import { SIM_HZ } from '../../src/sim/constants';
import type { SimEvent } from '../../src/sim/events';
import { drumLayout } from '../../src/sim/layout';
import { Simulation } from '../../src/sim/simulation';
import { LESSONS, Training, type LessonId } from '../../src/sim/training';
import { distance, run, withEnemy } from './enemyHelpers';

function begin(): { sim: Simulation; training: Training } {
  const sim = new Simulation(drumLayout(THE_DRUM));
  run(sim, 1);
  sim.drainEvents();
  return { sim, training: new Training(sim) };
}

/** Plays on for a while the way the game does: a few steps, then the lesson sees what happened. */
function play(sim: Simulation, training: Training, seconds: number): void {
  for (let n = 0; n < Math.round(seconds * SIM_HZ); n++) {
    sim.step();
    if (n % 2 === 1) training.update(sim.drainEvents());
  }
}

/** Skips ahead to a lesson. */
function at(id: LessonId): { sim: Simulation; training: Training } {
  const made = begin();
  while (made.training.lesson?.id !== id) made.training.skip();
  return made;
}

const HERE = { x: 0, z: 0 };

describe('the lessons', () => {
  it('cover every control, each with something to read', () => {
    expect(LESSONS.map((lesson) => lesson.id)).toEqual([
      'roll',
      'jump',
      'stomp',
      'break',
      'dive',
      'anchor',
      'parry',
    ]);
    for (const lesson of LESSONS) {
      expect(lesson.title.length).toBeGreaterThan(0);
      expect(lesson.text.length).toBeGreaterThan(20);
    }
  });

  it('start with rolling', () => {
    const { training } = begin();
    expect(training.index).toBe(0);
    expect(training.lesson?.id).toBe('roll');
    expect(training.finished).toBe(false);
    expect(training.progress).toBe(0);
  });
});

describe('the rolling lesson', () => {
  it('is not passed by standing still', () => {
    const { sim, training } = begin();
    play(sim, training, 3);
    expect(training.lesson?.id).toBe('roll');
    expect(training.progress).toBeLessThan(0.05);
  });

  it('fills up as the player rolls, and moves on', () => {
    const { sim, training } = begin();
    sim.input.moveX = 1;
    play(sim, training, 0.8);
    expect(training.progress).toBeGreaterThan(0.1);
    expect(training.progress).toBeLessThan(1);

    // Back and forth, to stay on the arena.
    for (let leg = 0; leg < 6 && training.lesson?.id === 'roll'; leg++) {
      sim.input.moveX = leg % 2 === 0 ? -1 : 1;
      play(sim, training, 1.2);
    }
    expect(training.lesson?.id).toBe('jump');
    expect(training.progress).toBe(0);
  });

  it('does not count being put back after a fall', () => {
    const { sim, training } = begin();
    sim.player.ball.place(8, sim.player.ball.y, 0);
    training.update([]);
    sim.player.ball.place(-8, sim.player.ball.y, 0);
    training.update([]);
    expect(training.progress).toBe(0);
  });
});

describe('the jumping lesson', () => {
  it('wants two jumps', () => {
    const { training } = at('jump');
    training.update([{ type: 'jump', ...HERE }]);
    expect(training.lesson?.id).toBe('jump');
    expect(training.progress).toBe(0.5);

    training.update([{ type: 'jump', ...HERE }]);
    expect(training.lesson?.id).toBe('stomp');
  });

  it('is passed by really jumping', () => {
    const { sim, training } = at('jump');
    for (let n = 0; n < 2; n++) {
      sim.input.jump = true;
      play(sim, training, 0.1);
      sim.input.jump = false;
      play(sim, training, 1.4);
    }
    expect(training.lesson?.id).toBe('stomp');
  });
});

describe('the stomping lesson', () => {
  it('is not passed by a tap', () => {
    const { sim, training } = at('stomp');
    sim.input.stomp = true;
    play(sim, training, 0.05);
    sim.input.stomp = false;
    play(sim, training, 0.5);
    expect(training.lesson?.id).toBe('stomp');
  });

  it('shows the charge building', () => {
    const { sim, training } = at('stomp');
    sim.input.stomp = true;
    play(sim, training, 0.5);
    expect(training.progress).toBeGreaterThan(0.35);
    expect(training.progress).toBeLessThan(0.6);
  });

  it('is passed by a full charge let go', () => {
    const { sim, training } = at('stomp');
    sim.input.stomp = true;
    play(sim, training, 1.2);
    expect(training.lesson?.id).toBe('stomp');
    sim.input.stomp = false;
    play(sim, training, 0.1);
    expect(training.lesson?.id).toBe('break');
  });
});

describe('the breaking lesson', () => {
  it('brings a Roller in on the far side from the player', () => {
    const { sim, training } = at('break');
    sim.player.ball.place(5, sim.player.ball.y, 0);
    training.update([]);

    expect(sim.enemies).toHaveLength(1);
    expect(sim.enemies[0].kind).toBe('roller');
    expect(sim.enemies[0].ball.x).toBeLessThan(-8);
    expect(distance(sim, sim.enemies[0])).toBeGreaterThan(12);
  });

  it('brings in only one at a time', () => {
    const { sim, training } = at('break');
    play(sim, training, 1);
    expect(sim.enemies).toHaveLength(1);
  });

  it('brings in another if the first goes over the edge', () => {
    const { sim, training } = at('break');
    training.update([]);
    const first = sim.enemies[0];
    first.ball.place(40, 0, 0);
    play(sim, training, 4);

    expect(sim.ringOuts).toBe(1);
    expect(training.lesson?.id).toBe('break');
    expect(sim.enemies).toHaveLength(1);
    expect(sim.enemies[0]).not.toBe(first);
  });

  it('is passed when the Roller is broken', () => {
    const { sim, training } = at('break');
    training.update([]);
    sim.enemies[0].broken = true;
    play(sim, training, 0.1);

    expect(training.lesson?.id).toBe('dive');
    expect(sim.enemies).toHaveLength(0);
  });
});

describe('the diving lesson', () => {
  it('is not passed by landing from an ordinary jump', () => {
    const { training } = at('dive');
    training.update([{ type: 'land', ...HERE, strength: 0.4 }]);
    expect(training.lesson?.id).toBe('dive');
    expect(training.progress).toBe(0);
  });

  it('is half done in the air and passed on landing', () => {
    const { training } = at('dive');
    training.update([{ type: 'dive', ...HERE }]);
    expect(training.progress).toBe(0.5);
    training.update([{ type: 'land', ...HERE, strength: 1 }]);
    expect(training.lesson?.id).toBe('anchor');
  });

  it('is passed by really diving', () => {
    const { sim, training } = at('dive');
    sim.input.jump = true;
    play(sim, training, 0.35);
    sim.input.jump = false;
    sim.input.stomp = true;
    play(sim, training, 0.1);
    sim.input.stomp = false;
    play(sim, training, 1);
    expect(training.lesson?.id).toBe('anchor');
  });
});

describe('the anchoring lesson', () => {
  it('is passed by a ram that lands on a dropped anchor', () => {
    const { sim, training } = at('anchor');
    sim.input.anchor = true;
    play(sim, training, 5);
    // The same Roller stays for the parry.
    expect(training.lesson?.id).toBe('parry');
    expect(sim.enemies).toHaveLength(1);
  });

  it('is not passed by being knocked about', () => {
    const { training } = at('anchor');
    training.update([{ type: 'hit', ...HERE }]);
    expect(training.lesson?.id).toBe('anchor');
  });
});

describe('the parry lesson', () => {
  it('is not passed by an ordinary block', () => {
    const { training } = at('parry');
    training.update([{ type: 'block', ...HERE }]);
    expect(training.lesson?.id).toBe('parry');
  });

  it('is passed by a parry, which ends the training and clears the arena', () => {
    const { sim, training } = at('parry');
    training.update([]);
    expect(sim.enemies).toHaveLength(1);

    training.update([{ type: 'parry', ...HERE, kind: 'roller' }]);
    expect(training.finished).toBe(true);
    expect(training.lesson).toBeNull();
    expect(sim.enemies).toHaveLength(0);
  });
});

describe('skipping', () => {
  it('moves on a lesson at a time and stops at the end', () => {
    const { training } = begin();
    for (let n = 0; n < LESSONS.length; n++) {
      expect(training.index).toBe(n);
      training.skip();
    }
    expect(training.finished).toBe(true);
    training.skip();
    expect(training.index).toBe(LESSONS.length);
  });

  it('takes the practice enemy away when the next lesson has no use for it', () => {
    const { sim, training } = at('break');
    training.update([]);
    expect(sim.enemies).toHaveLength(1);
    training.skip();
    expect(sim.enemies).toHaveLength(0);
  });

  it('does nothing more once the training is over', () => {
    const { sim, training } = at('parry');
    training.skip();
    const events: SimEvent[] = [{ type: 'jump', ...HERE }];
    training.update(events);
    play(sim, training, 0.5);
    expect(sim.enemies).toHaveLength(0);
    expect(training.finished).toBe(true);
  });
});

describe('a blocked ram', () => {
  it('is reported when the player is anchored, in place of a hit', () => {
    const { sim } = withEnemy('roller', 5);
    sim.drainEvents();
    sim.input.anchor = true;
    run(sim, 3);

    const types = sim.drainEvents().map((event) => event.type);
    expect(types).toContain('block');
    expect(types).not.toContain('hit');
  });

  it('is not reported when the ram simply lands', () => {
    const { sim } = withEnemy('roller', 5);
    sim.drainEvents();
    run(sim, 3);

    const types = sim.drainEvents().map((event) => event.type);
    expect(types).toContain('hit');
    expect(types).not.toContain('block');
  });
});

describe('clearing the arena', () => {
  it('takes enemies away without counting them', () => {
    const sim = new Simulation(drumLayout(THE_DRUM));
    sim.spawn('roller', 6, 0);
    sim.spawn('brute', -6, 0);
    sim.clearEnemies();
    sim.step();

    expect(sim.enemies).toHaveLength(0);
    expect(sim.shattered).toBe(0);
    expect(sim.ringOuts).toBe(0);
  });
});
