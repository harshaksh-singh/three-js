import { TENSION } from './constants';

export interface Material {
  readonly name: string;
  /** m/s */
  readonly speed: number;
  /** 1/s. Wave energy decays roughly as exp(-damping * t). */
  readonly damping: number;
  /**
   * Height difference between neighbouring nodes, in metres, beyond which the
   * material tears. Left out for materials that never tear.
   */
  readonly tearsAt?: number;
}

export const RUBBER = 0;
export const GEL = 1;
export const DRUMSKIN = 2;
export const SLACK = 3;
export const GLASS = 4;

/** Indexed by the ids above. */
export const MATERIALS: readonly Material[] = [
  { name: 'rubber', speed: 9, damping: 0.35 },
  // Slow and lossy: waves die in it, the player's own included.
  { name: 'gel', speed: 4.5, damping: 3 },
  // Fast and nearly lossless: a wave crosses the arena and comes back almost as strong.
  { name: 'drumskin', speed: 13, damping: 0.15 },
  // Very slow. A wave entering it bunches up into shorter, steeper crests.
  { name: 'slack', speed: 3.5, damping: 0.8 },
  // Behaves like rubber until it is stretched too far, then it is gone for good.
  { name: 'glass', speed: 9, damping: 0.35, tearsAt: 0.355 },
];

/** kg/m^2, from c^2 = tension / density. */
export function densityOf(material: Material): number {
  return TENSION / (material.speed * material.speed);
}
