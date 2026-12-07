/**
 * The backups table: a log of every backup attempt and its result. The
 * archives themselves live in the backups folder, which is the real list
 * (files copied in by hand, or made before a restore, appear there too).
 */
import type { Db } from '../../db/connection.js';
import type { BackupKind } from './backup-archive.js';

export interface BackupAttempt {
  filename: string;
  size: number;
  kind: BackupKind;
  status: 'ok' | 'failed';
  error: string | null;
  createdAt: number;
}

export interface BackupsRepository {
  record(attempt: BackupAttempt): void;
  /** The most recent attempt, of any kind. */
  last(): BackupAttempt | undefined;
  /** When the last successful backup of this kind was made. */
  lastOk(kind: BackupKind): number | undefined;
}

export function createBackupsRepository(db: Db): BackupsRepository {
  const insert = db.prepare<[string, number, string, string, string | null, number]>(
    `INSERT INTO backups (filename, size, kind, status, error, created_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT (filename) DO UPDATE SET size = excluded.size, status = excluded.status,
       error = excluded.error, created_at = excluded.created_at`,
  );
  const last = db.prepare<[], BackupAttempt>(
    `SELECT filename, size, kind, status, error, created_at AS createdAt
     FROM backups ORDER BY created_at DESC, id DESC LIMIT 1`,
  );
  const lastOk = db.prepare<[string], { at: number | null }>(
    "SELECT MAX(created_at) AS at FROM backups WHERE kind = ? AND status = 'ok'",
  );
  return {
    record: (a) => insert.run(a.filename, a.size, a.kind, a.status, a.error, a.createdAt),
    last: () => last.get(),
    lastOk: (kind) => lastOk.get(kind)?.at ?? undefined,
  };
}
