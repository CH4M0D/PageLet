/**
 * Backups: make them (by hand, every day, before updates and restores),
 * list and download them, and restore one.
 *
 * The backups folder is the list. The backups table logs each attempt, so
 * a failure is shown clearly even though it left no file behind.
 *
 * Automatic backups run once a day and keep the newest N (14 by default).
 * Only automatic ones are ever deleted; manual and safety backups stay until
 * someone removes them.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import type { Db } from '../../db/connection.js';
import { badRequest, notFound } from '../../shared/errors.js';
import { DAY, HOUR, type Clock } from '../../shared/time.js';
import type { Actor } from '../../shared/types.js';
import { assertCan } from '../auth/permissions.js';
import type { SettingsService } from '../settings/settings.service.js';
import {
  BackupError,
  createBackupArchive,
  parseBackupFilename,
  readBackupManifest,
  timestampForFilename,
  type BackupKind,
  type BackupManifest,
} from './backup-archive.js';
import type { BackupAttempt, BackupsRepository } from './backups.repository.js';
import { backupSchedule, DEFAULT_KEEP } from './backups.settings.js';
import { readRestoreResult, writeRestoreMarker, type RestoreResult } from './restore.js';

export interface BackupFile {
  filename: string;
  kind: BackupKind;
  createdAt: number;
  size: number;
}

export interface BackupSchedule {
  enabled: boolean;
  keep: number;
}

export interface BackupsService {
  /** Backups in the folder, newest first. */
  list(): BackupFile[];
  /** The most recent attempt and its result. */
  lastAttempt(): BackupAttempt | undefined;
  /** Makes a backup now. People need backups.manage; the system (no actor) may always. */
  create(kind: BackupKind, actor?: Actor): Promise<BackupFile>;
  /** Full path of a backup, for downloading. */
  path(actor: Actor, filename: string): string;
  manifest(actor: Actor, filename: string): Promise<BackupManifest>;
  /** Checks the backup, takes a safety backup, and leaves the restore for the next start. */
  requestRestore(actor: Actor | undefined, filename: string): Promise<void>;
  lastRestore(): Promise<RestoreResult | undefined>;
  schedule(): BackupSchedule;
  saveSchedule(actor: Actor, schedule: BackupSchedule): void;
  /** Run by the scheduler: a daily backup when one is due, then pruning. */
  runScheduled(): Promise<void>;
  /** True when automatic backups are on but none has worked for 2 days. */
  overdue(): boolean;
}

export function createBackupsService(deps: {
  db: Db;
  repository: BackupsRepository;
  settings: SettingsService;
  dataDir: string;
  backupDir: string;
  version: string;
  /** The newest database schema this version knows. */
  maxSchema: number;
  /** The installer's answer, used until the schedule is changed in the admin. */
  autoByDefault: boolean;
  clock: Clock;
  warn?: (message: string, error: unknown) => void;
}): BackupsService {
  const { repository } = deps;
  // One backup at a time: two at once would compete for disk and I/O.
  let queue: Promise<unknown> = Promise.resolve();

  const list = (): BackupFile[] => {
    let names: string[];
    try {
      names = readdirSync(deps.backupDir);
    } catch {
      // Missing, or not a folder (a failed mount): nothing to list. The last
      // attempt's error explains what went wrong.
      return [];
    }
    return names
      .flatMap((filename) => {
        const parsed = parseBackupFilename(filename);
        if (!parsed) return [];
        try {
          return [
            { filename, ...parsed, size: statSync(path.join(deps.backupDir, filename)).size },
          ];
        } catch {
          return [];
        }
      })
      .sort((a, b) => b.createdAt - a.createdAt || b.filename.localeCompare(a.filename));
  };

  const fileFor = (filename: string): string => {
    if (!parseBackupFilename(filename)) throw notFound();
    const file = path.join(deps.backupDir, filename);
    if (!existsSync(file)) throw notFound();
    return file;
  };

  const freeName = (kind: BackupKind, now: number): string => {
    const base = `pagelet-${timestampForFilename(now)}-${kind}`;
    for (let n = 1; n < 1000; n++) {
      const name = n === 1 ? `${base}.tar.gz` : `${base}-${String(n)}.tar.gz`;
      if (!existsSync(path.join(deps.backupDir, name))) return name;
    }
    throw new Error('too many backups in the same second');
  };

  const make = async (kind: BackupKind): Promise<BackupFile> => {
    const now = deps.clock();
    const filename = freeName(kind, now);
    const destination = path.join(deps.backupDir, filename);
    try {
      // Inside the try: a backups folder that can't be made is a failed backup.
      await mkdir(deps.backupDir, { recursive: true });
      await createBackupArchive({
        db: deps.db,
        dataDir: deps.dataDir,
        destination,
        kind,
        version: deps.version,
        now,
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      repository.record({
        filename,
        size: 0,
        kind,
        status: 'failed',
        error: reason,
        createdAt: now,
      });
      throw badRequest('backups.errors.failed', { params: { reason }, cause: error });
    }
    const size = statSync(destination).size;
    repository.record({ filename, size, kind, status: 'ok', error: null, createdAt: now });
    return { filename, kind, createdAt: now, size };
  };

  const create = (kind: BackupKind, actor?: Actor): Promise<BackupFile> => {
    if (actor) assertCan(actor, 'backups.manage');
    const run = queue.then(() => make(kind));
    queue = run.catch(() => undefined);
    return run;
  };

  const schedule = (): BackupSchedule =>
    deps.settings.get(backupSchedule) ?? { enabled: deps.autoByDefault, keep: DEFAULT_KEEP };

  /** Deletes automatic backups beyond the newest `keep`. */
  const prune = async (keep: number): Promise<void> => {
    const autos = list().filter((backup) => backup.kind === 'auto');
    for (const old of autos.slice(keep)) {
      try {
        await rm(path.join(deps.backupDir, old.filename), { force: true });
      } catch (error) {
        deps.warn?.(`could not delete old backup ${old.filename}`, error);
      }
    }
  };

  return {
    list,
    lastAttempt: () => repository.last(),
    create,

    path(actor, filename) {
      assertCan(actor, 'backups.manage');
      return fileFor(filename);
    },

    async manifest(actor, filename) {
      assertCan(actor, 'backups.manage');
      try {
        return await readBackupManifest(fileFor(filename));
      } catch (error) {
        if (error instanceof BackupError)
          throw badRequest('backups.errors.unusable', { params: { reason: error.message } });
        throw error;
      }
    },

    async requestRestore(actor, filename) {
      if (actor) assertCan(actor, 'backups.restore');
      const file = fileFor(filename);
      let manifest: BackupManifest;
      try {
        manifest = await readBackupManifest(file);
      } catch (error) {
        if (error instanceof BackupError)
          throw badRequest('backups.errors.unusable', { params: { reason: error.message } });
        throw error;
      }
      if (manifest.schema > deps.maxSchema) {
        throw badRequest('backups.errors.tooNew', { params: { version: manifest.version } });
      }
      // If the restore goes wrong, the site as it is now can be brought back.
      await create('pre-restore');
      await writeRestoreMarker(deps.dataDir, filename);
    },

    lastRestore: () => readRestoreResult(deps.dataDir),

    schedule,

    saveSchedule(actor, next) {
      assertCan(actor, 'backups.manage');
      deps.settings.set(backupSchedule, next);
    },

    async runScheduled() {
      const { enabled, keep } = schedule();
      if (!enabled) return;
      const last = repository.lastOk('auto') ?? 0;
      const lastAttempt = repository.last();
      // Once a day; after a failure, try again an hour later rather than every minute.
      const failedRecently =
        lastAttempt?.kind === 'auto' &&
        lastAttempt.status === 'failed' &&
        deps.clock() - lastAttempt.createdAt < HOUR;
      if (deps.clock() - last < DAY - 10 * 60 * 1000 || failedRecently) return;
      await create('auto');
      await prune(keep);
    },

    overdue() {
      if (!schedule().enabled) return false;
      const last = repository.last();
      if (last?.status === 'failed') return true;
      const lastOk = Math.max(repository.lastOk('auto') ?? 0, repository.lastOk('manual') ?? 0);
      // A brand-new site has had no chance yet.
      return lastOk > 0 && deps.clock() - lastOk > 2 * DAY;
    },
  };
}
