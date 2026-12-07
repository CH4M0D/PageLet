/**
 * Restoring a backup, in two steps:
 *
 *  1. `requestRestore` (admin or CLI): checks the backup can be used and
 *     leaves a marker, restore-pending.json, in the data folder. The app then
 *     restarts (Docker starts it again).
 *  2. `applyPendingRestore` (at startup, before the database is opened):
 *     unpacks the backup into a staging folder, checks the database, then
 *     swaps it in for the current database, media and brand files.
 *
 * Swapping files under an open database isn't safe, which is why it waits
 * for the restart. Migrations run right after, so an older backup is brought
 * up to date the same way an update would. If anything goes wrong before the
 * swap, the current site is left exactly as it was. The outcome is written
 * to restore-result.json for the Backups screen.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import Database from 'better-sqlite3';
import { z } from 'zod';
import { BACKUP_FILENAME, BackupError, DATABASE_NAME, extractBackup } from './backup-archive.js';

const PENDING = 'restore-pending.json';
const RESULT = 'restore-result.json';
const STAGING = '.restore-staging';
const DATABASE_FILE = 'docsite.db';

const pendingSchema = z.object({ filename: z.string().regex(BACKUP_FILENAME) });
const resultSchema = z.object({
  ok: z.boolean(),
  filename: z.string(),
  at: z.number(),
  error: z.string().nullable(),
});
export type RestoreResult = z.infer<typeof resultSchema>;

export async function writeRestoreMarker(dataDir: string, filename: string): Promise<void> {
  await mkdir(dataDir, { recursive: true });
  await writeFile(path.join(dataDir, PENDING), JSON.stringify({ filename }));
}

export function restorePending(dataDir: string): boolean {
  return existsSync(path.join(dataDir, PENDING));
}

export async function readRestoreResult(dataDir: string): Promise<RestoreResult | undefined> {
  try {
    return resultSchema.parse(JSON.parse(await readFile(path.join(dataDir, RESULT), 'utf8')));
  } catch {
    return undefined;
  }
}

/** Opens the restored database read-only and asks SQLite to check it. */
function checkDatabase(file: string): void {
  const db = new Database(file, { readonly: true, fileMustExist: true });
  try {
    const result = db.pragma('quick_check', { simple: true });
    if (result !== 'ok')
      throw new BackupError(`The database in the backup is damaged (${String(result)}).`);
    db.prepare('SELECT COUNT(*) FROM schema_migrations').get();
  } catch (error) {
    if (error instanceof BackupError) throw error;
    throw new BackupError("The database in the backup can't be opened.", { cause: error });
  } finally {
    db.close();
  }
}

/** Replaces `name` in the data folder with the staged one (or an empty folder). */
async function swapIn(dataDir: string, staging: string, name: string): Promise<void> {
  const live = path.join(dataDir, name);
  const staged = path.join(staging, name);
  await rm(live, { recursive: true, force: true });
  if (existsSync(staged)) await rename(staged, live);
  else await mkdir(live, { recursive: true });
}

/**
 * Applies a restore left by `requestRestore`, if there is one. Returns the
 * outcome, or undefined when nothing was pending. Never throws for a bad
 * backup: the site then starts as it was, and the result says why.
 */
export async function applyPendingRestore(options: {
  dataDir: string;
  backupDir: string;
  /** The newest database schema this version knows. */
  maxSchema: number;
  now: number;
}): Promise<RestoreResult | undefined> {
  const { dataDir } = options;
  const marker = path.join(dataDir, PENDING);
  if (!existsSync(marker)) return undefined;

  const staging = path.join(dataDir, STAGING);
  let filename = '';
  let result: RestoreResult;
  try {
    filename = pendingSchema.parse(JSON.parse(await readFile(marker, 'utf8'))).filename;
    await rm(staging, { recursive: true, force: true });
    await mkdir(staging, { recursive: true });
    await extractBackup(path.join(options.backupDir, filename), staging, options.maxSchema);
    checkDatabase(path.join(staging, DATABASE_NAME));

    // From here on the current site is replaced. A pre-restore backup was taken first.
    for (const suffix of ['', '-wal', '-shm']) {
      await rm(path.join(dataDir, `${DATABASE_FILE}${suffix}`), { force: true });
    }
    await rename(path.join(staging, DATABASE_NAME), path.join(dataDir, DATABASE_FILE));
    await swapIn(dataDir, staging, 'media');
    await mkdir(path.join(dataDir, 'media', 'thumbs'), { recursive: true });
    await swapIn(dataDir, staging, 'brand');
    result = { ok: true, filename, at: options.now, error: null };
  } catch (error) {
    const message =
      error instanceof BackupError
        ? error.message
        : (error as NodeJS.ErrnoException).code === 'ENOENT'
          ? 'The backup file is missing.'
          : `Unexpected error: ${error instanceof Error ? error.message : String(error)}`;
    result = { ok: false, filename, at: options.now, error: message };
  } finally {
    await rm(staging, { recursive: true, force: true });
    await rm(marker, { force: true });
  }
  await writeFile(path.join(dataDir, RESULT), JSON.stringify(result));
  return result;
}
