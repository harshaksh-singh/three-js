/**
 * The background music, written as data. Nothing here makes a sound: it only
 * says which notes fall on which step, so it can be tested without a speaker.
 * The audio engine reads it and plays it.
 */

/** What the music should feel like. Follows what the game is doing. */
export type Mood = 'menu' | 'fight' | 'boss' | 'over';

export type Voice = 'pad' | 'bass' | 'arp' | 'kick' | 'hat' | 'snare';

export interface Note {
  voice: Voice;
  /** Pitch as a MIDI note number. Ignored by the drums. */
  midi: number;
  /** Length in steps. A step is a sixteenth note. */
  steps: number;
  /** Loudness from 0 to 1, before the voice's own level is applied. */
  level: number;
}

export const STEPS_PER_BAR = 16;

/** Beats per minute for each mood. */
export const TEMPO: Record<Mood, number> = { menu: 84, fight: 110, boss: 128, over: 72 };

interface Chord {
  /** Root as a MIDI note in the bass register. */
  root: number;
  /** Semitones above the root that make up the chord. */
  tones: readonly number[];
}

const MINOR = [0, 3, 7, 10];
const MAJOR = [0, 4, 7, 11];

// MIDI numbers: D2 = 38, Eb2 = 39, F2 = 41, Bb1 = 34, C2 = 36, A1 = 33.
const D_MINOR: Chord = { root: 38, tones: MINOR };
const B_FLAT: Chord = { root: 34, tones: MAJOR };
const F_MAJOR: Chord = { root: 41, tones: MAJOR };
const C_MAJOR: Chord = { root: 36, tones: [0, 4, 7, 10] };
const E_FLAT: Chord = { root: 39, tones: MAJOR };
const A_MINOR: Chord = { root: 33, tones: MINOR };

/**
 * The chords each mood cycles through, one per bar-pair. All in D minor;
 * the boss swaps in the flattened second for a darker, more urgent colour.
 */
const PROGRESSION: Record<Mood, readonly Chord[]> = {
  menu: [D_MINOR, B_FLAT],
  fight: [D_MINOR, B_FLAT, F_MAJOR, C_MAJOR],
  boss: [D_MINOR, E_FLAT, D_MINOR, A_MINOR],
  over: [D_MINOR],
};

/** Bars each chord lasts. */
const BARS_PER_CHORD = 2;

/** Order in which the arpeggio walks the chord tones, up and back down. */
const ARP_WALK = [0, 1, 2, 3, 2, 1];

export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Length of one step in seconds at a mood's tempo. */
export function stepSeconds(mood: Mood): number {
  return 60 / TEMPO[mood] / 4;
}

/** The chord sounding at a step. */
export function chordAt(step: number, mood: Mood): Chord {
  const chords = PROGRESSION[mood];
  const index = Math.floor(step / (STEPS_PER_BAR * BARS_PER_CHORD)) % chords.length;
  return chords[index];
}

/**
 * Every note that starts on a given step.
 *
 * The moods are layers of one piece: the menu is the pad and a slow
 * arpeggio, a fight adds bass and drums, a boss doubles the pace of
 * everything and adds a snare.
 */
export function notesAt(step: number, mood: Mood): Note[] {
  const notes: Note[] = [];
  const chord = chordAt(step, mood);
  const inBar = step % STEPS_PER_BAR;
  const inChord = step % (STEPS_PER_BAR * BARS_PER_CHORD);

  // Pad: the whole chord, held for as long as the chord lasts.
  if (inChord === 0) {
    for (const tone of chord.tones.slice(0, 3)) {
      notes.push({
        voice: 'pad',
        midi: chord.root + 24 + tone,
        steps: STEPS_PER_BAR * BARS_PER_CHORD,
        level: mood === 'over' ? 0.6 : 1,
      });
    }
  }
  if (mood === 'over') return notes;

  // Arpeggio: quarter notes in the menu, eighths in a fight, sixteenths against a boss.
  const arpEvery = mood === 'menu' ? 4 : mood === 'fight' ? 2 : 1;
  if (inBar % arpEvery === 0) {
    const position = Math.floor(step / arpEvery);
    const tone = chord.tones[ARP_WALK[position % ARP_WALK.length]];
    // Every other pass sits an octave higher, so the line does not just repeat.
    const lift = Math.floor(position / ARP_WALK.length) % 2 === 1 ? 12 : 0;
    notes.push({
      voice: 'arp',
      midi: chord.root + 36 + tone + lift,
      steps: arpEvery,
      level: inBar % 4 === 0 ? 1 : 0.7,
    });
  }
  if (mood === 'menu') return notes;

  // Bass: eighth notes on the root, jumping an octave at the end of each bar.
  const bassEvery = mood === 'boss' ? 1 : 2;
  if (inBar % bassEvery === 0) {
    const jump = inBar >= 12 && inBar % 4 === 2 ? 12 : 0;
    notes.push({
      voice: 'bass',
      midi: chord.root + jump,
      steps: bassEvery,
      level: inBar % 4 === 0 ? 1 : 0.75,
    });
  }

  // Drums.
  if (inBar % 4 === 0) notes.push({ voice: 'kick', midi: 0, steps: 1, level: 1 });
  if (mood === 'boss' && inBar === 14) notes.push({ voice: 'kick', midi: 0, steps: 1, level: 0.8 });

  const hatEvery = mood === 'boss' ? 1 : 2;
  if (inBar % hatEvery === 0 && inBar % 4 !== 0) {
    notes.push({ voice: 'hat', midi: 0, steps: 1, level: inBar % 4 === 2 ? 1 : 0.5 });
  }

  if (inBar === 4 || inBar === 12) {
    notes.push({ voice: 'snare', midi: 0, steps: 1, level: mood === 'boss' ? 1 : 0.55 });
  }

  return notes;
}
