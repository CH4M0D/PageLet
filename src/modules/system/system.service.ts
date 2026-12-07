/**
 * Health and vital signs of the running app.
 *
 * `health()` is used by Docker's HEALTHCHECK, by the installer (to know when
 * the site is up) and by `docsite update` (to decide whether to roll back).
 * `stats()` fills the owner's System screen, and `lowDisk()` the dashboard
 * notice.
 */
import { existsSync, readdirSync, statfsSync, statSync } from 'node:fs';
import path from 'node:path';
import type { SystemRepository } from './system.repository.js';

export interface Health {
  ok: boolean;
  version: string;
  database: 'ok' | 'error';
}

export interface SystemStats {
  version: string;
  nodeVersion: string;
  uptimeSeconds: number;
  /** Resident memory of the app process, in bytes. */
  memory: number;
  databaseBytes: number;
  mediaBytes: number;
  mediaFiles: number;
  backupBytes: number;
  disk: { total: number; free: number } | null;
}

export interface SystemService {
  health(): Health;
  stats(): SystemStats;
  /** True when the data folder's disk is nearly full (under 1 GB or 5% free). */
  lowDisk(): boolean;
}

export interface SystemServiceDeps {
  repository: SystemRepository;
  version: string;
  dataDir: string;
  backupDir: string;
  databaseFile: string;
  onDatabaseError?: (error: unknown) => void;
}

const GB = 1024 ** 3;

/** Total size and count of the files directly inside `dir` (and one level of folders). */
function folderSize(dir: string, depth = 1): { bytes: number; files: number } {
  let bytes = 0;
  let files = 0;
  if (!existsSync(dir)) return { bytes, files };
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isFile()) {
      try {
        bytes += statSync(full).size;
        files += 1;
      } catch {
        // Removed while counting.
      }
    } else if (entry.isDirectory() && depth > 0) {
      const inner = folderSize(full, depth - 1);
      bytes += inner.bytes;
      files += inner.files;
    }
  }
  return { bytes, files };
}

function fileSize(file: string): number {
  try {
    return statSync(file).size;
  } catch {
    return 0;
  }
}

function disk(dir: string): { total: number; free: number } | null {
  try {
    const fs = statfsSync(dir);
    return { total: fs.blocks * fs.bsize, free: fs.bavail * fs.bsize };
  } catch {
    return null;
  }
}

export function createSystemService(deps: SystemServiceDeps): SystemService {
  return {
    health() {
      try {
        deps.repository.ping();
        return { ok: true, version: deps.version, database: 'ok' };
      } catch (error) {
        deps.onDatabaseError?.(error);
        return { ok: false, version: deps.version, database: 'error' };
      }
    },

    stats() {
      const media = folderSize(path.join(deps.dataDir, 'media'));
      return {
        version: deps.version,
        nodeVersion: process.versions.node,
        uptimeSeconds: Math.round(process.uptime()),
        memory: process.memoryUsage.rss(),
        databaseBytes: fileSize(deps.databaseFile) + fileSize(`${deps.databaseFile}-wal`),
        mediaBytes: media.bytes,
        // Each image has a thumbnail; count images, not files.
        mediaFiles: Math.round(media.files / 2),
        backupBytes: folderSize(deps.backupDir, 0).bytes,
        disk: disk(deps.dataDir),
      };
    },

    lowDisk() {
      const space = disk(deps.dataDir);
      return (
        space !== null && space.total > 0 && (space.free < GB || space.free / space.total < 0.05)
      );
    },
  };
}
