/**
 * Forward-only schema migrations.
 *
 * Migrations are plain SQL files named `NNNN_description.sql` in
 * db/migrations/. They run automatically at startup, in order, each in its own
 * transaction, and are recorded in `schema_migrations`.
 *
 * There are no "down" migrations. Rolling back means restoring the backup that
 * `beforeMigrate` takes, which is what `docsite update` does if the new
 * version fails its health check.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { MIGRATIONS_DIR } from '../shared/paths.js';
import type { Db } from './connection.js';

export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export interface MigrateOptions {
  /**
   * Called once, before the first pending migration runs, but only for a
   * database that already has data (a brand-new database has nothing to back up).
   */
  beforeMigrate?: (pending: readonly Migration[]) => Promise<void>;
}

export class MigrationError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'MigrationError';
  }
}

const FILE_PATTERN = /^(\d{4})_([a-z0-9_]+)\.sql$/;

export function loadMigrations(dir: string): Migration[] {
  const migrations = readdirSync(dir)
    .filter((file) => file.endsWith('.sql'))
    .map((file) => {
      const match = FILE_PATTERN.exec(file);
      if (!match?.[1] || !match[2]) {
        throw new MigrationError(
          `Migration file "${file}" must be named like 0001_description.sql`,
        );
      }
      return {
        version: Number(match[1]),
        name: match[2],
        sql: readFileSync(path.join(dir, file), 'utf8'),
      };
    })
    .sort((a, b) => a.version - b.version);

  // Gaps or duplicates usually mean a bad merge; refuse to guess.
  migrations.forEach((migration, index) => {
    if (migration.version !== index + 1) {
      throw new MigrationError(
        `Migrations must be numbered 0001, 0002, … without gaps; found ${String(migration.version).padStart(4, '0')} at position ${index + 1}`,
      );
    }
  });
  return migrations;
}

let latestKnown: number | undefined;

/** The newest schema version this build knows (from the migration files). */
export function latestSchemaVersion(dir: string = MIGRATIONS_DIR): number {
  latestKnown ??= loadMigrations(dir).at(-1)?.version ?? 0;
  return latestKnown;
}

function ensureMigrationsTable(db: Db): void {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at INTEGER NOT NULL
  ) STRICT`);
}

export function appliedVersion(db: Db): number {
  ensureMigrationsTable(db);
  const row = db.prepare('SELECT MAX(version) AS version FROM schema_migrations').get() as {
    version: number | null;
  };
  return row.version ?? 0;
}

export async function migrate(
  db: Db,
  migrations: readonly Migration[],
  options: MigrateOptions = {},
): Promise<{ applied: number[] }> {
  const current = appliedVersion(db);
  const latest = migrations.at(-1)?.version ?? 0;

  if (current > latest) {
    throw new MigrationError(
      `The database was created by a newer version of docsite (schema ${current}, this version knows ${latest}). ` +
        'Install the newer version again, or restore a backup made with this version.',
    );
  }

  const pending = migrations.filter((m) => m.version > current);
  if (pending.length === 0) return { applied: [] };

  if (current > 0 && options.beforeMigrate) await options.beforeMigrate(pending);

  const record = db.prepare(
    'INSERT INTO schema_migrations (version, name, applied_at) VALUES (?, ?, ?)',
  );
  for (const migration of pending) {
    const run = db.transaction(() => {
      db.exec(migration.sql);
      record.run(migration.version, migration.name, Date.now());
    });
    try {
      run();
    } catch (error) {
      throw new MigrationError(
        `Migration ${migration.version} (${migration.name}) failed and was rolled back`,
        { cause: error },
      );
    }
  }
  return { applied: pending.map((m) => m.version) };
}
