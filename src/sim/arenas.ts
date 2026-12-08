import type { DrumOptions } from './layout';

const QUARTER = Math.PI / 2;

/**
 * The Drum. Clamped stretches of rim reflect waves and act as a kerb: a ball has to climb
 * out of its own dent to cross one, so a weak knock is turned back. The four gaps have no
 * rim, and nothing stops a ball going over there.
 */
export const THE_DRUM: DrumOptions = {
  size: 96,
  spacing: 0.32,
  // Small enough that one ram, which carries the player about six metres,
  // is a real threat from most of the floor.
  radius: 13,
  rimWidth: 0.9,
  gelPatches: [{ x: -6, z: 3.5, radius: 3.2 }],
  gaps: [0.5, 1.5, 2.5, 3.5].map((quarter) => ({ angle: quarter * QUARTER, width: 0.7 })),
};
