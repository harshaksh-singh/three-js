import type { Difficulty } from '../sim/director';

export interface ScoreEntry {
  /** Name of the arena it was set on. Missing from scores saved before there was a choice. */
  arena?: string;
  score: number;
  /** Round reached, counting from 1. */
  round: number;
  difficulty: Difficulty;
  won: boolean;
  /** Day it was set, as YYYY-MM-DD. */
  date: string;
}

export const TABLE_SIZE = 8;
const STORAGE_KEY = 'slamwave.scores';

/** The part of `localStorage` this needs, so tests can pass a stand-in. */
export type ScoreStore = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * Adds a result to the table, best first, keeping only the top few.
 *
 * @returns the new table and the entry's place in it from 0, or null if it did not make it
 */
export function insertScore(
  table: readonly ScoreEntry[],
  entry: ScoreEntry,
): { table: ScoreEntry[]; rank: number | null } {
  // A new score goes below any equal one: whoever got there first keeps the place.
  let rank = table.findIndex((other) => entry.score > other.score);
  if (rank < 0) rank = table.length;
  if (rank >= TABLE_SIZE || entry.score <= 0) return { table: [...table], rank: null };

  const next = [...table.slice(0, rank), entry, ...table.slice(rank)].slice(0, TABLE_SIZE);
  return { table: next, rank };
}

function isEntry(value: unknown): value is ScoreEntry {
  if (typeof value !== 'object' || value === null) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.score === 'number' &&
    Number.isFinite(entry.score) &&
    typeof entry.round === 'number' &&
    typeof entry.won === 'boolean' &&
    typeof entry.date === 'string' &&
    (entry.difficulty === 'easy' || entry.difficulty === 'normal' || entry.difficulty === 'hard')
  );
}

/** Reads the saved table. Anything missing, damaged or unreadable gives an empty one. */
export function loadScores(store: ScoreStore): ScoreEntry[] {
  try {
    const saved: unknown = JSON.parse(store.getItem(STORAGE_KEY) ?? '[]');
    if (!Array.isArray(saved)) return [];
    return saved
      .filter(isEntry)
      .sort((a, b) => b.score - a.score)
      .slice(0, TABLE_SIZE);
  } catch {
    return [];
  }
}

export function saveScores(store: ScoreStore, table: readonly ScoreEntry[]): void {
  try {
    store.setItem(STORAGE_KEY, JSON.stringify(table));
  } catch {
    // Storage can be full or switched off. The game goes on without a saved table.
  }
}
