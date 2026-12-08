import { describe, expect, it } from 'vitest';
import { cueForPhase, moodFor, panFor } from '../../src/audio/cues';
import {
  STEPS_PER_BAR,
  TEMPO,
  chordAt,
  midiToHz,
  notesAt,
  stepSeconds,
  type Mood,
  type Voice,
} from '../../src/audio/score';

const MOODS: Mood[] = ['menu', 'fight', 'boss', 'over'];

/** Every note in the first `bars` bars of a mood. */
function bars(mood: Mood, count: number) {
  const notes = [];
  for (let step = 0; step < count * STEPS_PER_BAR; step++) notes.push(...notesAt(step, mood));
  return notes;
}

function voices(mood: Mood): Set<Voice> {
  return new Set(bars(mood, 8).map((note) => note.voice));
}

describe('the score', () => {
  it('turns note numbers into the right pitches', () => {
    expect(midiToHz(69)).toBeCloseTo(440, 6);
    expect(midiToHz(57)).toBeCloseTo(220, 6);
    expect(midiToHz(60)).toBeCloseTo(261.63, 1);
  });

  it('runs faster the more is at stake', () => {
    expect(TEMPO.over).toBeLessThan(TEMPO.menu);
    expect(TEMPO.menu).toBeLessThan(TEMPO.fight);
    expect(TEMPO.fight).toBeLessThan(TEMPO.boss);
    expect(stepSeconds('boss')).toBeLessThan(stepSeconds('fight'));
    expect(stepSeconds('fight')).toBeCloseTo(60 / 110 / 4, 9);
  });

  it('builds up in layers from the menu to a boss', () => {
    expect([...voices('over')]).toEqual(['pad']);
    expect(voices('menu')).toEqual(new Set(['pad', 'arp']));
    expect(voices('fight')).toEqual(new Set(['pad', 'arp', 'bass', 'kick', 'hat', 'snare']));
    expect(voices('boss')).toEqual(voices('fight'));
  });

  it('gets busier with each mood', () => {
    const count = (mood: Mood) => bars(mood, 8).length;
    expect(count('over')).toBeLessThan(count('menu'));
    expect(count('menu')).toBeLessThan(count('fight'));
    expect(count('fight')).toBeLessThan(count('boss'));
  });

  it('starts a held chord whenever the chord changes, and at no other time', () => {
    for (const mood of MOODS) {
      for (let step = 0; step < 16 * STEPS_PER_BAR; step++) {
        const pads = notesAt(step, mood).filter((note) => note.voice === 'pad');
        expect(pads.length).toBe(step % (2 * STEPS_PER_BAR) === 0 ? 3 : 0);
      }
    }
  });

  it('keeps a steady kick on every beat of a fight', () => {
    for (let step = 0; step < 4 * STEPS_PER_BAR; step++) {
      const kicks = notesAt(step, 'fight').filter((note) => note.voice === 'kick');
      expect(kicks.length).toBe(step % 4 === 0 ? 1 : 0);
    }
  });

  it('plays the arpeggio from the notes of the chord under it', () => {
    for (const mood of ['menu', 'fight', 'boss'] as const) {
      for (let step = 0; step < 16 * STEPS_PER_BAR; step++) {
        const chord = chordAt(step, mood);
        for (const note of notesAt(step, mood).filter((n) => n.voice === 'arp')) {
          const above = (note.midi - chord.root) % 12;
          expect(chord.tones.map((tone) => tone % 12)).toContain(above);
        }
      }
    }
  });

  it('keeps every pitch in a sensible range and every level between 0 and 1', () => {
    for (const mood of MOODS) {
      for (const note of bars(mood, 16)) {
        expect(note.level).toBeGreaterThan(0);
        expect(note.level).toBeLessThanOrEqual(1);
        expect(note.steps).toBeGreaterThan(0);
        if (note.voice === 'pad' || note.voice === 'arp' || note.voice === 'bass') {
          expect(note.midi).toBeGreaterThanOrEqual(30);
          expect(note.midi).toBeLessThanOrEqual(100);
        }
      }
    }
  });

  it('loops: the progression comes round again exactly', () => {
    const loop = 8 * STEPS_PER_BAR;
    for (let step = 0; step < loop; step += 7) {
      expect(chordAt(step, 'fight')).toBe(chordAt(step + loop, 'fight'));
      expect(chordAt(step, 'boss')).toBe(chordAt(step + loop, 'boss'));
    }
  });

  it('gives the boss a chord the ordinary fight never uses', () => {
    const roots = (mood: Mood) => {
      const seen = new Set<number>();
      for (let step = 0; step < 8 * STEPS_PER_BAR; step += STEPS_PER_BAR) {
        seen.add(chordAt(step, mood).root);
      }
      return seen;
    };
    const boss = [...roots('boss')];
    expect(boss.some((root) => !roots('fight').has(root))).toBe(true);
  });

  it('is the same every time', () => {
    expect(bars('boss', 4)).toEqual(bars('boss', 4));
  });
});

describe('choosing the music', () => {
  it('follows the state of the game', () => {
    expect(moodFor('ready', false)).toBe('menu');
    expect(moodFor('intro', false)).toBe('fight');
    expect(moodFor('fight', false)).toBe('fight');
    expect(moodFor('cleared', false)).toBe('fight');
    expect(moodFor('fight', true)).toBe('boss');
    expect(moodFor('intro', true)).toBe('boss');
    expect(moodFor('won', true)).toBe('over');
    expect(moodFor('lost', false)).toBe('over');
  });
});

describe('cues for the game moving on', () => {
  it('announces a round, and a boss differently', () => {
    expect(cueForPhase('ready', 'intro', false)).toBe('round');
    expect(cueForPhase('cleared', 'intro', true)).toBe('boss');
  });

  it('marks a round cleared, a win and a loss', () => {
    expect(cueForPhase('fight', 'cleared', false)).toBe('cleared');
    expect(cueForPhase('fight', 'won', true)).toBe('won');
    expect(cueForPhase('fight', 'lost', false)).toBe('lost');
  });

  it('stays quiet when nothing has changed or nothing needs saying', () => {
    expect(cueForPhase('fight', 'fight', false)).toBeNull();
    expect(cueForPhase('intro', 'fight', false)).toBeNull();
    expect(cueForPhase(null, 'ready', false)).toBeNull();
    expect(cueForPhase('lost', 'ready', false)).toBeNull();
  });
});

describe('placing a sound left or right', () => {
  const lookingNorth = { x: 0, z: -1 };

  it('puts things on the right of the screen in the right speaker', () => {
    expect(panFor(6.5, 0, lookingNorth, 13)).toBeCloseTo(0.5, 6);
    expect(panFor(-6.5, 0, lookingNorth, 13)).toBeCloseTo(-0.5, 6);
    expect(panFor(0, 9, lookingNorth, 13)).toBeCloseTo(0, 6);
  });

  it('follows the camera when it is turned round', () => {
    const lookingSouth = { x: 0, z: 1 };
    expect(panFor(6.5, 0, lookingSouth, 13)).toBeCloseTo(-0.5, 6);
    const lookingEast = { x: 1, z: 0 };
    expect(panFor(0, 6.5, lookingEast, 13)).toBeCloseTo(0.5, 6);
  });

  it('never goes past fully left or fully right', () => {
    expect(panFor(100, 0, lookingNorth, 13)).toBe(1);
    expect(panFor(-100, 0, lookingNorth, 13)).toBe(-1);
  });
});
