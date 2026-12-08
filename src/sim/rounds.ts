import type { EnemyKind } from './enemy';

/** A group of enemies of one kind arriving one after another. */
export interface Arrival {
  /** Seconds into the round at which the first one drops in. */
  after: number;
  kind: EnemyKind;
  count: number;
  /** Seconds between one and the next. */
  every: number;
}

export interface Round {
  title: string;
  arrivals: Arrival[];
  /** True for a boss round, which is announced differently. */
  boss?: boolean;
}

/** Shorthand for one group of arrivals. */
function wave(after: number, kind: EnemyKind, count: number, every = 0.6): Arrival {
  return { after, kind, count, every };
}

/**
 * The campaign for the Drum: twenty rounds in two acts, each ending in a boss.
 *
 * The first act teaches one thing at a time: the ram, crowds, the Hopper,
 * the Brute. The second act mixes them in growing numbers. Enemies also get
 * faster and tougher with every round; see `hardened`.
 */
export const ROUNDS: readonly Round[] = [
  { title: 'First contact', arrivals: [wave(0, 'roller', 4, 2.2)] },
  {
    title: 'Pairs',
    arrivals: [wave(0, 'roller', 2), wave(5, 'roller', 2), wave(10, 'roller', 3)],
  },
  { title: 'It jumps', arrivals: [wave(0, 'hopper', 3, 2.5), wave(7, 'roller', 3, 1)] },
  { title: 'The rush', arrivals: [wave(0, 'roller', 5, 0.7), wave(6, 'roller', 5, 0.7)] },
  {
    title: 'Heavy',
    arrivals: [wave(0, 'brute', 1), wave(3, 'roller', 4, 1), wave(9, 'brute', 2, 2)],
  },
  { title: 'Light feet', arrivals: [wave(0, 'hopper', 4, 1.2), wave(7, 'hopper', 4, 1.2)] },
  {
    title: 'Mixed company',
    arrivals: [
      wave(0, 'roller', 4),
      wave(2, 'hopper', 3, 2),
      wave(9, 'roller', 3),
      wave(10, 'brute', 1),
    ],
  },
  {
    title: 'No room',
    arrivals: [wave(0, 'roller', 6, 0.5), wave(5, 'brute', 2, 1.5), wave(9, 'roller', 5, 0.5)],
  },
  {
    title: 'Crossfire',
    arrivals: [
      wave(0, 'hopper', 4, 1),
      wave(1, 'brute', 2, 3),
      wave(8, 'roller', 5, 0.6),
      wave(12, 'hopper', 3, 1),
    ],
  },
  {
    title: 'The Warden',
    boss: true,
    arrivals: [
      wave(0, 'warden', 1),
      wave(10, 'roller', 3, 1),
      wave(24, 'hopper', 3, 1),
      wave(38, 'roller', 4, 1),
      wave(52, 'brute', 2, 2),
    ],
  },
  {
    title: 'Aftermath',
    arrivals: [wave(0, 'roller', 6, 0.5), wave(4, 'hopper', 4, 1), wave(11, 'roller', 5, 0.5)],
  },
  {
    title: 'Iron',
    arrivals: [wave(0, 'brute', 3, 1.5), wave(4, 'roller', 5, 0.6), wave(11, 'brute', 3, 1.5)],
  },
  {
    title: 'Swarm',
    arrivals: [wave(0, 'roller', 8, 0.4), wave(6, 'roller', 8, 0.4), wave(13, 'roller', 4, 0.4)],
  },
  {
    title: 'Hop storm',
    arrivals: [wave(0, 'hopper', 6, 0.7), wave(3, 'brute', 2, 2), wave(9, 'hopper', 6, 0.7)],
  },
  {
    title: 'Squeeze',
    arrivals: [
      wave(0, 'brute', 3, 1),
      wave(2, 'hopper', 5, 0.8),
      wave(10, 'brute', 3, 1),
      wave(12, 'roller', 4),
    ],
  },
  {
    title: 'Tide',
    arrivals: [
      wave(0, 'roller', 8, 0.4),
      wave(3, 'hopper', 5, 0.8),
      wave(10, 'roller', 8, 0.4),
      wave(14, 'hopper', 3, 0.8),
    ],
  },
  {
    title: 'Heavy rain',
    arrivals: [wave(0, 'brute', 4, 1), wave(5, 'roller', 8, 0.5), wave(12, 'brute', 4, 1)],
  },
  {
    title: 'Everything',
    arrivals: [
      wave(0, 'roller', 6, 0.4),
      wave(1, 'hopper', 5, 0.8),
      wave(4, 'brute', 3, 1.2),
      wave(11, 'roller', 6, 0.4),
      wave(13, 'hopper', 4, 0.8),
    ],
  },
  {
    title: 'Last breath',
    arrivals: [
      wave(0, 'brute', 3, 1),
      wave(1, 'roller', 8, 0.4),
      wave(5, 'hopper', 6, 0.7),
      wave(12, 'brute', 3, 1),
      wave(13, 'roller', 6, 0.4),
    ],
  },
  {
    title: 'The Tyrant',
    boss: true,
    arrivals: [
      wave(0, 'tyrant', 1),
      wave(8, 'roller', 4, 0.8),
      wave(20, 'hopper', 4, 0.8),
      wave(32, 'brute', 2, 2),
      wave(44, 'roller', 5, 0.8),
      wave(58, 'hopper', 4, 0.8),
      wave(72, 'brute', 3, 2),
    ],
  },
];
