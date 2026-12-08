export type UpgradeId =
  | 'echo'
  | 'heavyHeel'
  | 'reserves'
  | 'quickCharge'
  | 'ironGrip'
  | 'ballast'
  | 'featherfall'
  | 'secondWind';

export interface Upgrade {
  id: UpgradeId;
  name: string;
  text: string;
  /** How many times it can be taken. */
  max: number;
}

export const UPGRADES: readonly Upgrade[] = [
  {
    id: 'echo',
    name: 'Echo',
    text: 'Each stomp repeats a moment later at 60% strength. Catches Hoppers as they land.',
    max: 2,
  },
  { id: 'heavyHeel', name: 'Heavy Heel', text: 'Stomps hit 15% harder and reach further.', max: 2 },
  { id: 'reserves', name: 'Deep Reserves', text: 'Energy refills 30% faster.', max: 3 },
  { id: 'quickCharge', name: 'Quick Charge', text: 'Stomps charge 20% faster.', max: 2 },
  { id: 'ironGrip', name: 'Iron Grip', text: 'A ram takes your grip for 35% less time.', max: 2 },
  { id: 'ballast', name: 'Ballast', text: 'Anchoring uses 40% less energy.', max: 2 },
  {
    id: 'featherfall',
    name: 'Featherfall',
    text: 'Jump 20% higher, and dives cost no energy.',
    max: 1,
  },
  { id: 'secondWind', name: 'Second Wind', text: 'Gain a life.', max: 2 },
];

export type Levels = Record<UpgradeId, number>;

export function noLevels(): Levels {
  return {
    echo: 0,
    heavyHeel: 0,
    reserves: 0,
    quickCharge: 0,
    ironGrip: 0,
    ballast: 0,
    featherfall: 0,
    secondWind: 0,
  };
}

/** What the upgrades taken so far change about the player. Each is a multiplier unless noted. */
export interface Boosts {
  /** Extra stomps that follow each one. A count, not a multiplier. */
  echoes: number;
  slam: number;
  regen: number;
  chargeTime: number;
  stagger: number;
  anchorDrain: number;
  jump: number;
  diveCost: number;
}

/** Seconds between a stomp and its echo. Long enough to land in a Hopper's recovery. */
export const ECHO_DELAY = 1.3;
/** Each echo is this share of the one before it. */
export const ECHO_FALLOFF = 0.6;

export function boostsFor(levels: Levels): Boosts {
  return {
    echoes: levels.echo,
    slam: Math.pow(1.15, levels.heavyHeel),
    regen: 1 + 0.3 * levels.reserves,
    chargeTime: Math.pow(0.8, levels.quickCharge),
    stagger: Math.pow(0.65, levels.ironGrip),
    anchorDrain: Math.pow(0.6, levels.ballast),
    jump: 1 + 0.2 * levels.featherfall,
    diveCost: levels.featherfall > 0 ? 0 : 1,
  };
}

/**
 * Picks upgrades to offer: different from each other and never one that is
 * already at its limit.
 *
 * @param random returns a number from 0 up to but not including 1
 */
export function offerUpgrades(levels: Levels, random: () => number, count = 3): UpgradeId[] {
  const open = UPGRADES.filter((upgrade) => levels[upgrade.id] < upgrade.max).map((u) => u.id);
  const picked: UpgradeId[] = [];
  while (picked.length < count && open.length > 0) {
    picked.push(open.splice(Math.floor(random() * open.length), 1)[0]);
  }
  return picked;
}
