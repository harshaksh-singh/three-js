import {
  drumLayout,
  ellipseLayout,
  raftLayout,
  ringLayout,
  type Arc,
  type ArenaLayout,
  type DrumOptions,
  type EllipseOptions,
  type RaftOptions,
  type RingOptions,
} from './layout';
import { DRUMSKIN, GLASS, SLACK } from './materials';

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

// Rails at the short ends send a wave back down the floor. The long sides are open.
const THE_RAFT: RaftOptions = {
  size: 96,
  spacing: 0.32,
  width: 24,
  depth: 15,
  railWidth: 0.9,
  gelPatches: [
    { x: -6.5, z: 2.5, radius: 2.8 },
    { x: 6.5, z: -2.5, radius: 2.8 },
  ],
};

// Drumskin loses so little that a ring spreading from one focus closes in again on the other.
const WHISPER_HALL: EllipseOptions = {
  size: 96,
  spacing: 0.32,
  a: 13.5,
  b: 8.5,
  rimWidth: 0.9,
  floor: DRUMSKIN,
  gaps: [1, 3].map((quarter) => ({ angle: quarter * QUARTER, width: 0.5 })),
};

const THE_RING: RingOptions = {
  size: 96,
  spacing: 0.32,
  radius: 13,
  rimWidth: 0.9,
  hole: 3.5,
  gaps: THE_DRUM.gaps,
  gelPatches: [
    { x: -8, z: 0, radius: 2.6, material: SLACK },
    { x: 8, z: 0, radius: 2.6, material: SLACK },
  ],
};

// The panes stop short of the ring where enemies drop in, so a broken pane never leaves an
// enemy arriving over a hole.
const THE_GLASSHOUSE: DrumOptions = {
  size: 96,
  spacing: 0.32,
  radius: 12,
  rimWidth: 0.9,
  gaps: [0, 2].map((quarter) => ({ angle: quarter * QUARTER, width: 0.7 })),
  gelPatches: [
    ...[90, 210, 330].map((degrees) => ({
      x: Math.cos((degrees * Math.PI) / 180) * 5.5,
      z: Math.sin((degrees * Math.PI) / 180) * 5.5,
      radius: 2.8,
      material: GLASS,
    })),
    { x: 0, z: -7, radius: 2.4, material: SLACK },
  ],
};

export interface Arena {
  id: string;
  name: string;
  /** For the start screen. */
  blurb: string;
  build(): ArenaLayout;
  /** Also where the player is put back after a fall. Must be on free membrane. */
  start: { x: number; z: number };
  /** Metres from the centre. Must be on free membrane all round. */
  spawnRing: number;
  /** Metres from the centre to the furthest floor. For the camera and for placing sound. */
  reach: number;
  /** For arenas that are a clamped circle. */
  frame?: { radius: number; gaps: readonly Arc[] };
}

export const ARENAS: readonly Arena[] = [
  {
    id: 'drum',
    name: 'The Drum',
    blurb: 'A clamped rim that turns you back, and four gaps that do not.',
    build: () => drumLayout(THE_DRUM),
    start: { x: 0, z: 0 },
    spawnRing: 9.5,
    reach: THE_DRUM.radius,
    frame: { radius: THE_DRUM.radius, gaps: THE_DRUM.gaps ?? [] },
  },
  {
    id: 'raft',
    name: 'The Raft',
    blurb: 'Rails at the two ends only: the long sides have no rim at all.',
    build: () => raftLayout(THE_RAFT),
    start: { x: 0, z: 0 },
    spawnRing: 6,
    // To its corners, not just along its length, so the camera takes all of it in.
    reach: Math.hypot(THE_RAFT.width, THE_RAFT.depth) / 2,
  },
  {
    id: 'hall',
    name: 'Whisper Hall',
    blurb: 'A stomp at one focus of the ellipse comes together again at the other.',
    build: () => ellipseLayout(WHISPER_HALL),
    start: { x: 0, z: 0 },
    spawnRing: 6.5,
    reach: WHISPER_HALL.a,
  },
  {
    id: 'ring',
    name: 'The Ring',
    blurb: 'A hole in the middle, so there is an edge to go over on both sides of you.',
    build: () => ringLayout(THE_RING),
    start: { x: 0, z: 8 },
    spawnRing: 9.5,
    reach: THE_RING.radius,
    frame: { radius: THE_RING.radius, gaps: THE_RING.gaps ?? [] },
  },
  {
    id: 'glasshouse',
    name: 'The Glasshouse',
    blurb: 'Panes of glass floor that break away under a hard stomp and do not come back.',
    build: () => drumLayout(THE_GLASSHOUSE),
    start: { x: 0, z: 0 },
    spawnRing: 9,
    reach: THE_GLASSHOUSE.radius,
    frame: { radius: THE_GLASSHOUSE.radius, gaps: THE_GLASSHOUSE.gaps ?? [] },
  },
];
