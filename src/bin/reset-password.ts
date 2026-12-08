/**
 * Recovery when someone is locked out and email isn't set up:
 *
 *   node dist/bin/reset-password.js you@example.com
 *
 * (Self-hosters run `sudo pagelet reset-password you@example.com`, which runs
 * this inside the container.) It prints a one-time link to choose a new
 * password instead of taking a password as an argument, so the new password
 * never ends up in shell history or process lists.
 */
import { loadConfig } from '../config.js';
import { openDatabase } from '../db/connection.js';
import { appliedVersion } from '../db/migrate.js';
import { createAuthRepository } from '../modules/auth/auth.repository.js';
import { createAuthService, RESET_TTL } from '../modules/auth/auth.service.js';
import { createUsersRepository } from '../modules/users/users.repository.js';
import { HOUR, systemClock } from '../shared/time.js';

function main(): number {
  const email = process.argv[2];
  if (!email) {
    console.error('Usage: reset-password <email>');
    return 2;
  }

  const config = loadConfig(process.env);
  const db = openDatabase(config.databaseFile);
  try {
    if (appliedVersion(db) === 0) {
      console.error('This site has not been set up yet. Finish setup in the browser first.');
      return 1;
    }
    const auth = createAuthService({
      repository: createAuthRepository(db),
      users: createUsersRepository(db),
      clock: systemClock,
    });
    const token = auth.createPasswordReset(email);
    if (!token) {
      console.error(`No account uses the email ${email}. Check the spelling and try again.`);
      return 1;
    }
    const base = config.publicUrl ?? '';
    console.warn(`Open this link to choose a new password for ${email}:\n`);
    console.warn(`  ${base}/admin/reset?token=${token}\n`);
    console.warn(`The link works once and expires in ${RESET_TTL / HOUR} hours.`);
    if (!base) console.warn('Add your site address in front of it, e.g. https://docs.example.com');
    return 0;
  } finally {
    db.close();
  }
}

process.exitCode = main();
