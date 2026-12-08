import type { Phase } from '../sim/director';
import type { Mood } from './score';

/** Sounds that come from the game's arc and the interface, not from the arena. */
export type GameCue = 'round' | 'boss' | 'cleared' | 'won' | 'lost' | 'pause' | 'resume' | 'select';

/** Which music fits the state of the game. */
export function moodFor(phase: Phase, bossRound: boolean): Mood {
  switch (phase) {
    case 'ready':
      return 'menu';
    case 'won':
    case 'lost':
      return 'over';
    default:
      return bossRound ? 'boss' : 'fight';
  }
}

/**
 * The cue, if any, for the game moving from one phase to another.
 *
 * @param bossRound whether the round being entered or left is a boss round
 */
export function cueForPhase(from: Phase | null, to: Phase, bossRound: boolean): GameCue | null {
  if (from === to) return null;
  switch (to) {
    case 'intro':
      return bossRound ? 'boss' : 'round';
    case 'cleared':
      return 'cleared';
    case 'won':
      return 'won';
    case 'lost':
      return 'lost';
    default:
      return null;
  }
}

/**
 * Where a sound sits between the left and right speakers, from -1 to 1, for
 * something at world position `x` as seen along a camera heading.
 *
 * @param heading unit vector along the ground in the direction the camera looks
 * @param halfWidth distance from the centre at which a sound is fully to one side
 */
export function panFor(
  x: number,
  z: number,
  heading: { x: number; z: number },
  halfWidth: number,
): number {
  // The camera's right-hand direction is its heading turned a quarter circle.
  const across = x * -heading.z + z * heading.x;
  return Math.max(-1, Math.min(1, across / halfWidth));
}
