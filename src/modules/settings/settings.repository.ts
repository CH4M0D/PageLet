/**
 * SQL for the key/value `settings` table. Values are JSON text; parsing and
 * validation happen in the service.
 */
import type { Db } from '../../db/connection.js';

export interface SettingsRepository {
  get(key: string): string | undefined;
  set(key: string, json: string, now: number): void;
  delete(key: string): void;
}

export function createSettingsRepository(db: Db): SettingsRepository {
  const select = db.prepare<[string], { value: string }>(
    'SELECT value FROM settings WHERE key = ?',
  );
  const upsert = db.prepare<[string, string, number]>(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  );
  const remove = db.prepare<[string]>('DELETE FROM settings WHERE key = ?');

  return {
    get: (key) => select.get(key)?.value,
    set: (key, json, now) => {
      upsert.run(key, json, now);
    },
    delete: (key) => {
      remove.run(key);
    },
  };
}
