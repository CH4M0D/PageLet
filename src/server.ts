/**
 * Process entry point: apply a pending restore, open and migrate the
 * database (with a backup first), start listening and the background jobs,
 * and shut down cleanly when Docker stops the container.
 *
 * Startup problems are printed in plain English (not a stack trace), because
 * they're usually seen by someone running `pagelet logs` on their server.
 */
import { statSync } from 'node:fs';
import path from 'node:path';
import { buildApp } from './app.js';
import { ConfigError, loadConfig } from './config.js';
import { openDatabase } from './db/connection.js';
import { latestSchemaVersion, loadMigrations, migrate, MigrationError } from './db/migrate.js';
import { startScheduler } from './jobs/scheduler.js';
import { createBackupArchive, timestampForFilename } from './modules/backups/backup-archive.js';
import { createBackupsRepository } from './modules/backups/backups.repository.js';
import { applyPendingRestore } from './modules/backups/restore.js';
import { APP_VERSION, MIGRATIONS_DIR } from './shared/paths.js';

async function main(): Promise<void> {
  const config = loadConfig(process.env);

  // A restore chosen in the admin (or with `pagelet restore`) happens here,
  // before anything has the database open.
  const restored = await applyPendingRestore({
    dataDir: config.dataDir,
    backupDir: config.backupDir,
    maxSchema: latestSchemaVersion(),
    now: Date.now(),
  });
  if (restored?.ok) console.warn(`\n  Restored the backup ${restored.filename}.\n`);
  else if (restored) {
    console.error(
      `\n  Restoring ${restored.filename} didn't work, so the site starts as it was.\n  ${restored.error ?? ''}\n`,
    );
  }

  const db = openDatabase(config.databaseFile);

  let safetyBackup: { filename: string; at: number } | undefined;
  await migrate(db, loadMigrations(MIGRATIONS_DIR), {
    beforeMigrate: async () => {
      const at = Date.now();
      const filename = `pagelet-${timestampForFilename(at)}-pre-migration.tar.gz`;
      await createBackupArchive({
        db,
        dataDir: config.dataDir,
        destination: path.join(config.backupDir, filename),
        kind: 'pre-migration',
        version: APP_VERSION,
        now: at,
      });
      safetyBackup = { filename, at };
    },
  });
  // Logged once the table is known to exist.
  if (safetyBackup) {
    createBackupsRepository(db).record({
      filename: safetyBackup.filename,
      size: statSync(path.join(config.backupDir, safetyBackup.filename)).size,
      kind: 'pre-migration',
      status: 'ok',
      error: null,
      createdAt: safetyBackup.at,
    });
  }

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    scheduler.stop();
    app.log.info({ signal }, 'shutting down');
    app
      .close()
      .catch((error: unknown) => {
        app.log.error({ err: error }, 'error during shutdown');
      })
      .finally(() => {
        db.close();
        process.exit(0);
      });
  };

  const app = await buildApp({
    config,
    db,
    // In Docker the container starts again by itself (restart: unless-stopped).
    requestRestart: config.supervised
      ? () => {
          shutdown('restart');
        }
      : undefined,
  });

  const scheduler = startScheduler({
    jobs: app.backgroundJobs,
    firstRunMs: 60_000,
    onError: (job, error) => {
      app.log.error({ err: error, job }, 'background job failed');
    },
  });

  process.once('SIGTERM', () => {
    shutdown('SIGTERM');
  });
  process.once('SIGINT', () => {
    shutdown('SIGINT');
  });

  await app.listen({ host: config.host, port: config.port });
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError || error instanceof MigrationError) {
    console.error(`\nPageLet could not start.\n\n${error.message}\n`);
    if (error.cause) console.error(error.cause);
  } else {
    console.error('PageLet could not start because of an unexpected error:', error);
  }
  process.exit(1);
});
