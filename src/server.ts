/**
 * Process entry point: read config, open and migrate the database, start
 * listening, and shut down cleanly when Docker stops the container.
 *
 * Startup problems are printed in plain English (not a stack trace), because
 * they're usually seen by someone running `docsite logs` on their server.
 */
import { buildApp } from './app.js';
import { ConfigError, loadConfig } from './config.js';
import { openDatabase } from './db/connection.js';
import { loadMigrations, migrate, MigrationError } from './db/migrate.js';
import { snapshotDatabase } from './modules/backups/database-snapshot.js';
import { MIGRATIONS_DIR } from './shared/paths.js';

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const db = openDatabase(config.databaseFile);

  await migrate(db, loadMigrations(MIGRATIONS_DIR), {
    beforeMigrate: async () => {
      await snapshotDatabase(db, config.backupDir, 'pre-migration');
    },
  });

  const app = await buildApp({ config, db });

  const shutdown = (signal: string): void => {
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
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);

  await app.listen({ host: config.host, port: config.port });
}

main().catch((error: unknown) => {
  if (error instanceof ConfigError || error instanceof MigrationError) {
    console.error(`\ndocsite could not start.\n\n${error.message}\n`);
    if (error.cause) console.error(error.cause);
  } else {
    console.error('docsite could not start because of an unexpected error:', error);
  }
  process.exit(1);
});
