import { TENSION } from './constants';

export interface Material {
  readonly name: string;
  /** m/s */
  readonly speed: number;
  /** 1/s. Wave energy decays roughly as exp(-damping * t). */
  readonly damping: number;
}

export const RUBBER = 0;
export const GEL = 1;

export const MATERIALS: readonly Material[] = [
  { name: 'rubber', speed: 9, damping: 0.35 },
  { name: 'gel', speed: 4.5, damping: 3 },
];

/** kg/m^2, from c^2 = tension / density. */
export function densityOf(material: Material): number {
  return TENSION / (material.speed * material.speed);
}
