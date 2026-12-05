/**
 * Opens the SQLite database with the settings the whole app relies on.
 *
 * - WAL mode lets readers keep reading while a write is in progress, which
 *   matters because the public site and the admin share one file.
 * - Foreign keys are off by default in SQLite; we need them for cascades.
 * - busy_timeout waits briefly instead of failing when the backup job or a
 *   migration holds a lock.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

export type Db = Database.Database;

export function openDatabase(file: string): Db {
  if (file !== ':memory:') mkdirSync(path.dirname(file), { recursive: true });

  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  // NORMAL is safe in WAL mode: a power cut can lose the last commit, never corrupt the file.
  db.pragma('synchronous = NORMAL');
  return db;
}
