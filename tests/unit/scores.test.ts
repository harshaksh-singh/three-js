import { describe, expect, it } from 'vitest';
import {
  TABLE_SIZE,
  insertScore,
  loadScores,
  saveScores,
  type ScoreEntry,
  type ScoreStore,
} from '../../src/ui/scores';

function entry(score: number, extra: Partial<ScoreEntry> = {}): ScoreEntry {
  return { score, round: 3, difficulty: 'normal', won: false, date: '2026-12-08', ...extra };
}

/** A stand-in for the browser's storage. */
function memoryStore(
  initial: Record<string, string> = {},
): ScoreStore & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem: (key) => data[key] ?? null,
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

describe('the high-score table', () => {
  it('puts the first score in first place', () => {
    const { table, rank } = insertScore([], entry(500));
    expect(rank).toBe(0);
    expect(table.map((e) => e.score)).toEqual([500]);
  });

  it('keeps scores best first', () => {
    let table: ScoreEntry[] = [];
    for (const score of [300, 900, 100, 600]) table = insertScore(table, entry(score)).table;
    expect(table.map((e) => e.score)).toEqual([900, 600, 300, 100]);
  });

  it('reports where a new score landed', () => {
    const table = [entry(900), entry(600), entry(300)];
    expect(insertScore(table, entry(700)).rank).toBe(1);
    expect(insertScore(table, entry(100)).rank).toBe(3);
    expect(insertScore(table, entry(1000)).rank).toBe(0);
  });

  it('puts a tie below the score that was there first', () => {
    const first = entry(500, { date: '2026-12-01' });
    const { table, rank } = insertScore([first], entry(500, { date: '2026-12-08' }));
    expect(rank).toBe(1);
    expect(table[0]).toBe(first);
  });

  it('keeps only the top few', () => {
    let table: ScoreEntry[] = [];
    for (let n = 1; n <= TABLE_SIZE + 4; n++) table = insertScore(table, entry(n * 100)).table;
    expect(table).toHaveLength(TABLE_SIZE);
    expect(table[0].score).toBe((TABLE_SIZE + 4) * 100);
    expect(table[TABLE_SIZE - 1].score).toBe(500);
  });

  it('turns away a score that does not make the table', () => {
    let table: ScoreEntry[] = [];
    for (let n = 1; n <= TABLE_SIZE; n++) table = insertScore(table, entry(n * 100)).table;
    const result = insertScore(table, entry(50));
    expect(result.rank).toBeNull();
    expect(result.table).toEqual(table);
  });

  it('does not list a score of zero', () => {
    expect(insertScore([], entry(0)).rank).toBeNull();
  });

  it('does not change the table it was given', () => {
    const table = [entry(900), entry(300)];
    insertScore(table, entry(600));
    expect(table.map((e) => e.score)).toEqual([900, 300]);
  });
});

describe('saving the table', () => {
  it('reads back what was saved', () => {
    const store = memoryStore();
    const table = [entry(900, { won: true, difficulty: 'hard' }), entry(300)];
    saveScores(store, table);
    expect(loadScores(store)).toEqual(table);
  });

  it('starts empty when nothing has been saved', () => {
    expect(loadScores(memoryStore())).toEqual([]);
  });

  it('starts empty when what was saved is not readable', () => {
    expect(loadScores(memoryStore({ 'slamwave.scores': '{not json' }))).toEqual([]);
    expect(loadScores(memoryStore({ 'slamwave.scores': '"a string"' }))).toEqual([]);
  });

  it('drops damaged rows and keeps the good ones, in order', () => {
    const saved = JSON.stringify([
      entry(300),
      { score: 'lots' },
      null,
      entry(900),
      { ...entry(700), difficulty: 'impossible' },
    ]);
    const table = loadScores(memoryStore({ 'slamwave.scores': saved }));
    expect(table.map((e) => e.score)).toEqual([900, 300]);
  });

  it('carries on when storage refuses to save or load', () => {
    const broken: ScoreStore = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(() => saveScores(broken, [entry(100)])).not.toThrow();
    expect(loadScores(broken)).toEqual([]);
  });
});
