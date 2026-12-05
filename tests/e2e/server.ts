/**
 * The server Playwright tests run against: a fresh database in a temporary
 * folder, setup already finished, and one owner account.
 * Uses the built client assets, so run `npm run build:client` first
 * (`npm run test:e2e` does).
 */
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildApp } from '../../src/app.js';
import { loadConfig } from '../../src/config.js';
import { openDatabase } from '../../src/db/connection.js';
import { loadMigrations, migrate } from '../../src/db/migrate.js';
import { MIGRATIONS_DIR } from '../../src/shared/paths.js';
import { completeSetup, createUser } from '../helpers/app.js';
import { E2E_PORT, E2E_USER } from './fixtures.js';

const dataDir = mkdtempSync(path.join(tmpdir(), 'docsite-e2e-'));
const config = loadConfig({
  NODE_ENV: 'test',
  DATA_DIR: dataDir,
  PORT: String(E2E_PORT),
  APP_SECRET: 'e2e-secret-'.padEnd(40, 'x'),
  SETUP_TOKEN: 'e2e-setup-token-0123456789',
});
const db = openDatabase(config.databaseFile);
await migrate(db, loadMigrations(MIGRATIONS_DIR));
completeSetup(db);
await createUser(db, { ...E2E_USER, role: 'owner', name: 'Owner' });

const app = await buildApp({ config, db });
await app.listen({ port: E2E_PORT, host: '127.0.0.1' });
console.warn(`e2e server ready on http://127.0.0.1:${E2E_PORT} (data in ${dataDir})`);
