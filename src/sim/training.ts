import type { EnemyKind } from './enemy';
import type { SimEvent } from './events';
import type { Simulation } from './simulation';

export type LessonId = 'roll' | 'jump' | 'stomp' | 'break' | 'dive' | 'anchor' | 'parry';

export interface Lesson {
  id: LessonId;
  title: string;
  text: string;
  /** Kept on the arena for the length of the lesson, and replaced if it goes. */
  enemy?: EnemyKind;
}

export const LESSONS: readonly Lesson[] = [
  { id: 'roll', title: 'Roll', text: 'Roll around the arena with W A S D or the arrow keys.' },
  { id: 'jump', title: 'Jump', text: 'Press Space to jump. Do it twice.' },
  {
    id: 'stomp',
    title: 'Stomp',
    text: 'Hold F or the left mouse button until the ring stops growing, then let go.',
  },
  {
    id: 'break',
    title: 'Break it',
    text: 'Only a shockwave breaks an enemy. Catch the Roller inside the ring before it rams you.',
    enemy: 'roller',
  },
  {
    id: 'dive',
    title: 'Dive',
    text: 'Jump, then press stomp in the air to dive. The landing is a shockwave too.',
  },
  {
    id: 'anchor',
    title: 'Anchor',
    text: 'Hold Shift when the Roller flashes white. Anchored, its ram cannot move you.',
    enemy: 'roller',
  },
  {
    id: 'parry',
    title: 'Parry',
    text: 'Now keep Shift up until the ram is about to land, then press it. The Roller is thrown back.',
    enemy: 'roller',
  },
];

/** Metres of rolling that finish the first lesson. */
const ROLL_DISTANCE = 10;
const JUMPS = 2;
/** A stomp let go at or above this charge counts as a full one. */
const FULL_CHARGE = 0.95;

/**
 * Walks a new player through the controls one at a time. It only watches the simulation
 * and brings in something to practise on; falling off costs nothing because no game is
 * running.
 */
export class Training {
  /** The lesson that is running. Equal to `LESSONS.length` once they are all done. */
  index = 0;
  /** 0 to 1 through the current lesson. */
  progress = 0;

  private lastX: number;
  private lastZ: number;
  private count = 0;
  private dived = false;

  constructor(private readonly sim: Simulation) {
    this.lastX = sim.player.ball.x;
    this.lastZ = sim.player.ball.z;
  }

  get lesson(): Lesson | null {
    return LESSONS[this.index] ?? null;
  }

  get finished(): boolean {
    return this.index >= LESSONS.length;
  }

  /** Call once a frame with what the simulation has reported since the last call. */
  update(events: readonly SimEvent[]): void {
    const lesson = this.lesson;
    if (!lesson) return;

    const { sim } = this;
    const ball = sim.player.ball;
    const moved = Math.hypot(ball.x - this.lastX, ball.z - this.lastZ);
    this.lastX = ball.x;
    this.lastZ = ball.z;
    const saw = (type: SimEvent['type']): boolean => events.some((event) => event.type === type);

    switch (lesson.id) {
      case 'roll':
        // More than a metre in one frame is being put back after a fall, not rolling.
        if (ball.grounded && moved < 1) this.count += moved;
        this.progress = Math.min(1, this.count / ROLL_DISTANCE);
        break;
      case 'jump':
        this.count += events.filter((event) => event.type === 'jump').length;
        this.progress = Math.min(1, this.count / JUMPS);
        break;
      case 'stomp': {
        const full = events.some((event) => event.type === 'slam' && event.strength >= FULL_CHARGE);
        // Until then the bar follows the charge, and stops just short of the end.
        this.progress = full ? 1 : sim.player.charge * 0.9;
        break;
      }
      case 'break':
        this.progress = saw('shatter') ? 1 : 0;
        break;
      case 'dive':
        if (saw('dive')) this.dived = true;
        if (!this.dived) this.progress = 0;
        else this.progress = saw('land') ? 1 : 0.5;
        break;
      case 'anchor':
        this.progress = saw('block') || saw('parry') ? 1 : 0;
        break;
      case 'parry':
        this.progress = saw('parry') ? 1 : 0;
        break;
    }

    if (this.progress >= 1) this.advance();
    else if (lesson.enemy && sim.enemies.length === 0) this.bringIn(lesson.enemy);
  }

  /** Moves on without finishing the lesson. */
  skip(): void {
    if (!this.finished) this.advance();
  }

  private advance(): void {
    const before = this.lesson?.enemy;
    this.index++;
    this.progress = 0;
    this.count = 0;
    this.dived = false;
    // Whatever was being practised on stays only if the next lesson wants the same thing.
    if (this.lesson?.enemy !== before) this.sim.clearEnemies();
  }

  /** Drops the practice enemy in on the far side of the arena from the player. */
  private bringIn(kind: EnemyKind): void {
    const { x, z } = this.sim.player.ball;
    const angle = Math.hypot(x, z) > 0.5 ? Math.atan2(-z, -x) : 0;
    const ring = this.sim.spawnRing;
    this.sim.spawn(kind, Math.cos(angle) * ring, Math.sin(angle) * ring);
  }
}
