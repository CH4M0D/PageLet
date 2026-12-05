/**
 * Consistent copy of the live SQLite database, made with SQLite's online
 * backup API, so it is safe even while the site is serving requests.
 *
 * This is the building block for every kind of backup. The full backup
 * archive (database + media in one .tar.gz) wraps the file this produces.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import type { Db } from '../../db/connection.js';

/** 2026-12-05T06:30:01.123Z → 20261205-063001 */
export function timestampForFilename(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
}

export async function snapshotDatabase(
  db: Db,
  destinationDir: string,
  label: string,
  now: number = Date.now(),
): Promise<string> {
  mkdirSync(destinationDir, { recursive: true });
  const file = path.join(destinationDir, `${label}-${timestampForFilename(now)}.sqlite`);
  await db.backup(file);
  return file;
}
