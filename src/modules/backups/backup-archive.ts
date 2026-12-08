/**
 * The backup archive: one .tar.gz holding everything a site needs.
 *
 *   backup.json        what made it: app version, database schema, kind, time
 *   database.sqlite    a consistent copy of the database (SQLite's online backup)
 *   media/…            uploaded images and their thumbnails
 *   brand/…            logo and favicon
 *
 * Reading checks every name against that layout and refuses anything else,
 * so a hand-made archive can't place files anywhere unexpected.
 */
import { randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';
import type { Db } from '../../db/connection.js';
import { appliedVersion } from '../../db/migrate.js';
import {
  fileSink,
  memorySink,
  readTarGz,
  TarError,
  writeTarGz,
  type TarSink,
  type TarSource,
} from '../../shared/tar.js';
import { BRAND_FILENAME } from '../appearance/brand-images.js';
import { MEDIA_FILENAME } from '../media/media.storage.js';

export const BACKUP_KINDS = [
  'auto',
  'manual',
  'pre-migration',
  'pre-update',
  'pre-restore',
] as const;
export type BackupKind = (typeof BACKUP_KINDS)[number];

/**
 * pagelet-20261207-063001-auto.tar.gz (and -2, -3… if two land in the same
 * second). docsite-… is the same backup from before the project was renamed.
 */
export const BACKUP_FILENAME =
  /^(?:pagelet|docsite)-(\d{8})-(\d{6})-(auto|manual|pre-migration|pre-update|pre-restore)(?:-\d{1,3})?\.tar\.gz$/;

export const MANIFEST_NAME = 'backup.json';
export const DATABASE_NAME = 'database.sqlite';
const THUMB_FILENAME = /^[a-f0-9]{24}\.webp$/;

export const manifestSchema = z.object({
  format: z.literal(1),
  // docsite: made before the project was renamed to PageLet.
  app: z.enum(['pagelet', 'docsite']),
  version: z.string().max(50),
  schema: z.number().int().min(0),
  kind: z.enum(BACKUP_KINDS),
  createdAt: z.number().int(),
});
export type BackupManifest = z.infer<typeof manifestSchema>;

/** A backup that can't be used, with a reason to show. */
export class BackupError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'BackupError';
  }
}

/** 2026-12-05T06:30:01.123Z → 20261205-063001 */
export function timestampForFilename(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
}

/** The kind and time a backup's file name records, or undefined if it isn't one of ours. */
export function parseBackupFilename(
  filename: string,
): { kind: BackupKind; createdAt: number } | undefined {
  const match = BACKUP_FILENAME.exec(filename);
  if (!match?.[1] || !match[2]) return undefined;
  const [d, t] = [match[1], match[2]];
  const createdAt = Date.UTC(
    Number(d.slice(0, 4)),
    Number(d.slice(4, 6)) - 1,
    Number(d.slice(6, 8)),
    Number(t.slice(0, 2)),
    Number(t.slice(2, 4)),
    Number(t.slice(4, 6)),
  );
  return { kind: match[3] as BackupKind, createdAt };
}

/** Files in `dir` whose names pass `pattern`, as archive entries under `prefix`. */
function listFiles(dir: string, prefix: string, pattern: RegExp): TarSource[] {
  let names: string[];
  try {
    names = readdirSync(dir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  return names
    .filter((name) => pattern.test(name))
    .sort()
    .map((name) => ({ name: `${prefix}/${name}`, file: path.join(dir, name) }));
}

/**
 * Writes a complete backup archive to `destination`. The database copy is
 * made in the same folder first, then removed. A half-written archive never
 * keeps the final name.
 */
export async function createBackupArchive(options: {
  db: Db;
  dataDir: string;
  destination: string;
  kind: BackupKind;
  version: string;
  now: number;
}): Promise<void> {
  const dir = path.dirname(options.destination);
  const id = randomBytes(6).toString('hex');
  const snapshot = path.join(dir, `.snapshot-${id}.sqlite`);
  const manifestFile = path.join(dir, `.manifest-${id}.json`);
  const partial = `${options.destination}.partial-${id}`;
  try {
    await options.db.backup(snapshot);
    const manifest: BackupManifest = {
      format: 1,
      app: 'pagelet',
      version: options.version,
      schema: appliedVersion(options.db),
      kind: options.kind,
      createdAt: options.now,
    };
    await writeFile(manifestFile, JSON.stringify(manifest, null, 2), { flag: 'wx' });
    const media = path.join(options.dataDir, 'media');
    await writeTarGz(partial, [
      { name: MANIFEST_NAME, file: manifestFile },
      { name: DATABASE_NAME, file: snapshot },
      ...listFiles(media, 'media', MEDIA_FILENAME),
      ...listFiles(path.join(media, 'thumbs'), 'media/thumbs', THUMB_FILENAME),
      ...listFiles(path.join(options.dataDir, 'brand'), 'brand', BRAND_FILENAME),
    ]);
    await rename(partial, options.destination);
  } finally {
    await Promise.all([snapshot, manifestFile, partial].map((file) => rm(file, { force: true })));
  }
}

function readManifest(data: Buffer): BackupManifest {
  try {
    return manifestSchema.parse(JSON.parse(data.toString('utf8')));
  } catch (error) {
    throw new BackupError(
      "This file isn't a PageLet backup (its description is missing or damaged).",
      {
        cause: error,
      },
    );
  }
}

/** Reads only the description at the start of a backup. */
export async function readBackupManifest(file: string): Promise<BackupManifest> {
  const found: { manifest?: BackupManifest } = {};
  try {
    await readTarGz(file, (name) => {
      // The description comes first; once it's read, the rest isn't needed.
      if (found.manifest) return 'stop';
      if (name !== MANIFEST_NAME) throw new BackupError("This file isn't a PageLet backup.");
      return memorySink(64 * 1024, (data) => {
        found.manifest = readManifest(data);
      });
    });
  } catch (error) {
    if (error instanceof BackupError) throw error;
    if (error instanceof TarError)
      throw new BackupError(`The backup can't be read: ${error.message}.`);
    throw error;
  }
  if (!found.manifest) throw new BackupError("This file isn't a PageLet backup.");
  return found.manifest;
}

/** Where an archive entry goes inside `target`, or undefined if it isn't part of a backup. */
function placeEntry(name: string, target: string): string | undefined {
  if (name === DATABASE_NAME) return path.join(target, DATABASE_NAME);
  const parts = name.split('/');
  if (parts.length === 2 && parts[0] === 'media' && MEDIA_FILENAME.test(parts[1] ?? ''))
    return path.join(target, 'media', parts[1] ?? '');
  if (
    parts.length === 3 &&
    parts[0] === 'media' &&
    parts[1] === 'thumbs' &&
    THUMB_FILENAME.test(parts[2] ?? '')
  )
    return path.join(target, 'media', 'thumbs', parts[2] ?? '');
  if (parts.length === 2 && parts[0] === 'brand' && BRAND_FILENAME.test(parts[1] ?? ''))
    return path.join(target, 'brand', parts[1] ?? '');
  return undefined;
}

/**
 * Unpacks a backup into `target` (an empty folder): database.sqlite, media/
 * and brand/. Refuses archives from a newer database schema than `maxSchema`.
 */
export async function extractBackup(
  file: string,
  target: string,
  maxSchema: number,
): Promise<BackupManifest> {
  // Filled in by the callback below (an object, so the checks after it see the changes).
  const found: { manifest?: BackupManifest; database: boolean } = { database: false };
  try {
    await readTarGz(file, async (name): Promise<TarSink> => {
      if (!found.manifest) {
        if (name !== MANIFEST_NAME) throw new BackupError("This file isn't a PageLet backup.");
        return memorySink(64 * 1024, (data) => {
          const manifest = readManifest(data);
          if (manifest.schema > maxSchema) {
            throw new BackupError(
              `This backup was made by a newer version of PageLet (${manifest.version}). Update PageLet first, then restore it.`,
            );
          }
          found.manifest = manifest;
        });
      }
      const destination = placeEntry(name, target);
      if (!destination) throw new BackupError(`The backup contains an unexpected file: ${name}`);
      if (name === DATABASE_NAME) found.database = true;
      return fileSink(destination);
    });
  } catch (error) {
    if (error instanceof BackupError) throw error;
    if (error instanceof TarError)
      throw new BackupError(`The backup can't be read: ${error.message}.`);
    throw error;
  }
  if (!found.manifest || !found.database)
    throw new BackupError('The backup is incomplete: it has no database.');
  return found.manifest;
}
