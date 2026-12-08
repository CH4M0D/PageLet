/**
 * Storage for visitor statistics: counts per day (stats_daily) and today's
 * visitor hashes (stats_visitors). See migration 0003 for the tables.
 */
import type { Db } from '../../db/connection.js';

/** What a count is of. Totals use the key ''. */
export type StatKind =
  | 'views'
  | 'visitors'
  | 'hour-views'
  | 'hour-visitors'
  | 'page'
  | 'entry'
  | 'source'
  | 'country'
  | 'device'
  | 'browser'
  | 'os'
  | 'search'
  | 'search-none'
  | 'missing'
  | 'missing-from';

/** Distinct keys one kind may add in a day; past it, new keys count as OTHER_KEY. */
export const KEYS_PER_DAY = 1000;
export const OTHER_KEY = '(other)';

export interface KeyCount {
  key: string;
  count: number;
}

export interface DayCount {
  day: string;
  count: number;
}

export interface StatsRepository {
  /** Adds one to each count, all in one transaction. */
  bump(day: string, items: readonly (readonly [StatKind, string])[]): void;
  /** Records a visitor for the day; true if they weren't recorded yet. */
  addVisitor(day: string, hash: string): boolean;
  deleteVisitorsBefore(day: string): void;
  /** Totals of one kind, by key, largest first. */
  top(kind: StatKind, from: string, to: string, limit: number): KeyCount[];
  /** One kind's total per day. */
  perDay(kind: StatKind, from: string, to: string): DayCount[];
  total(kind: StatKind, from: string, to: string): number;
  deleteBefore(day: string): void;
  clear(): void;
}

export function createStatsRepository(db: Db): StatsRepository {
  const exists = db.prepare<[string, string, string], 1>(
    'SELECT 1 FROM stats_daily WHERE day = ? AND kind = ? AND key = ?',
  );
  const keysToday = db.prepare<[string, string], { n: number }>(
    'SELECT COUNT(*) AS n FROM stats_daily WHERE day = ? AND kind = ?',
  );
  const increment = db.prepare<[string, string, string]>(
    `INSERT INTO stats_daily (day, kind, key, count) VALUES (?, ?, ?, 1)
     ON CONFLICT (day, kind, key) DO UPDATE SET count = count + 1`,
  );
  const insertVisitor = db.prepare<[string, string]>(
    'INSERT OR IGNORE INTO stats_visitors (day, hash) VALUES (?, ?)',
  );
  const top = db.prepare<[string, string, string, number], KeyCount>(
    `SELECT key, SUM(count) AS count FROM stats_daily
     WHERE kind = ? AND day BETWEEN ? AND ?
     GROUP BY key ORDER BY count DESC, key LIMIT ?`,
  );
  const perDay = db.prepare<[string, string, string], DayCount>(
    `SELECT day, SUM(count) AS count FROM stats_daily
     WHERE kind = ? AND day BETWEEN ? AND ?
     GROUP BY day ORDER BY day`,
  );
  const total = db.prepare<[string, string, string], { n: number | null }>(
    'SELECT SUM(count) AS n FROM stats_daily WHERE kind = ? AND day BETWEEN ? AND ?',
  );

  // Hours are keyed per day ('hour-views', '13'), so they are per-day counts too.
  const bump = db.transaction((day: string, items: readonly (readonly [StatKind, string])[]) => {
    for (const [kind, key] of items) {
      let stored = key;
      if (!exists.get(day, kind, key) && (keysToday.get(day, kind)?.n ?? 0) >= KEYS_PER_DAY) {
        stored = OTHER_KEY;
      }
      increment.run(day, kind, stored);
    }
  });

  return {
    bump: (day, items) => {
      bump(day, items);
    },
    addVisitor: (day, hash) => insertVisitor.run(day, hash).changes === 1,
    deleteVisitorsBefore: (day) => {
      db.prepare('DELETE FROM stats_visitors WHERE day < ?').run(day);
    },
    top: (kind, from, to, limit) => top.all(kind, from, to, limit),
    perDay: (kind, from, to) => perDay.all(kind, from, to),
    total: (kind, from, to) => total.get(kind, from, to)?.n ?? 0,
    deleteBefore: (day) => {
      db.prepare('DELETE FROM stats_daily WHERE day < ?').run(day);
    },
    clear: () => {
      db.exec('DELETE FROM stats_daily; DELETE FROM stats_visitors;');
    },
  };
}
