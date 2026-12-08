import type { DrumOptions } from './layout';

/**
 * The Drum: a round, rim-clamped membrane with one patch of gel. Because the
 * rim reflects everything, a stomp comes back to roughly where it started.
 */
export const THE_DRUM: DrumOptions = {
  size: 128,
  spacing: 0.32,
  radius: 18,
  rimWidth: 0.9,
  gelPatches: [{ x: -8, z: 5, radius: 4.5 }],
};
