/**
 * Backups from the command line, run inside the container by the `pagelet`
 * command (cli/pagelet):
 *
 *   node dist/bin/backups.js create [manual|pre-update]
 *       Makes a backup. Prints the file name on the last line.
 *   node dist/bin/backups.js restore <file name>
 *       Checks the backup, makes a pre-restore backup, and leaves the restore
 *       for the next start. The CLI then restarts the app.
 *
 * Both work while the site is running.
 */
import { loadConfig } from '../config.js';
import { openDatabase } from '../db/connection.js';
import { latestSchemaVersion } from '../db/migrate.js';
import { createBackupsRepository } from '../modules/backups/backups.repository.js';
import { createBackupsService } from '../modules/backups/backups.service.js';
import { createSettingsRepository } from '../modules/settings/settings.repository.js';
import { createSettingsService } from '../modules/settings/settings.service.js';
import { createTranslator } from '../i18n/index.js';
import { AppError } from '../shared/errors.js';
import { APP_VERSION } from '../shared/paths.js';
import { systemClock } from '../shared/time.js';

const USAGE = 'Usage: backups create [manual|pre-update]   |   backups restore <file name>';

async function main(): Promise<number> {
  const [command, argument] = process.argv.slice(2);
  const config = loadConfig(process.env);
  const db = openDatabase(config.databaseFile);
  try {
    const backups = createBackupsService({
      db,
      repository: createBackupsRepository(db),
      settings: createSettingsService(createSettingsRepository(db), systemClock),
      dataDir: config.dataDir,
      backupDir: config.backupDir,
      version: APP_VERSION,
      maxSchema: latestSchemaVersion(),
      autoByDefault: config.autoBackups,
      clock: systemClock,
    });

    if (command === 'create') {
      const kind = argument ?? 'manual';
      if (kind !== 'manual' && kind !== 'pre-update') {
        console.error(USAGE);
        return 2;
      }
      const backup = await backups.create(kind);
      process.stdout.write(`${backup.filename}\n`);
      return 0;
    }

    if (command === 'restore' && argument) {
      await backups.requestRestore(undefined, argument);
      process.stdout.write(`Ready to restore ${argument}. It happens when PageLet restarts.\n`);
      return 0;
    }

    console.error(USAGE);
    return 2;
  } catch (error) {
    if (error instanceof AppError) {
      const t = createTranslator('en');
      console.error(
        error.code === 'NOT_FOUND'
          ? 'There is no backup with that name.'
          : t(error.messageKey, error.params),
      );
      return 1;
    }
    throw error;
  } finally {
    db.close();
  }
}

process.exitCode = await main();
