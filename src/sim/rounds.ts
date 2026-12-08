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
}

/**
 * The campaign for the Drum. Each round introduces or leans on one idea:
 * first the ram, then crowds, then the Hopper, then both together.
 */
export const ROUNDS: readonly Round[] = [
  {
    title: 'First contact',
    arrivals: [{ after: 0, kind: 'roller', count: 3, every: 3.5 }],
  },
  {
    title: 'Pairs',
    arrivals: [
      { after: 0, kind: 'roller', count: 2, every: 0.6 },
      { after: 6, kind: 'roller', count: 2, every: 0.6 },
      { after: 12, kind: 'roller', count: 2, every: 0.6 },
    ],
  },
  {
    title: 'It jumps',
    arrivals: [
      { after: 0, kind: 'hopper', count: 2, every: 4 },
      { after: 9, kind: 'roller', count: 2, every: 1 },
    ],
  },
  {
    title: 'The rush',
    arrivals: [
      { after: 0, kind: 'roller', count: 4, every: 0.8 },
      { after: 7, kind: 'roller', count: 4, every: 0.8 },
    ],
  },
  {
    title: 'Light feet',
    arrivals: [
      { after: 0, kind: 'hopper', count: 3, every: 1.5 },
      { after: 8, kind: 'hopper', count: 2, every: 1.5 },
    ],
  },
  {
    title: 'Mixed company',
    arrivals: [
      { after: 0, kind: 'roller', count: 3, every: 1 },
      { after: 2, kind: 'hopper', count: 3, every: 2.5 },
      { after: 11, kind: 'roller', count: 3, every: 1 },
    ],
  },
  {
    title: 'No room',
    arrivals: [
      { after: 0, kind: 'roller', count: 5, every: 0.7 },
      { after: 5, kind: 'hopper', count: 2, every: 1 },
      { after: 10, kind: 'roller', count: 4, every: 0.7 },
    ],
  },
  {
    title: 'Everything at once',
    arrivals: [
      { after: 0, kind: 'roller', count: 4, every: 0.6 },
      { after: 1, kind: 'hopper', count: 3, every: 1.2 },
      { after: 9, kind: 'roller', count: 4, every: 0.6 },
      { after: 10, kind: 'hopper', count: 3, every: 1.2 },
    ],
  },
];
