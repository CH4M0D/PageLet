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
import sharp from 'sharp';
import { completeSetup, createUser, fakeFetch, type WebAnswer } from '../helpers/app.js';
import { E2E_PORT, E2E_USER, E2E_VIDEO } from './fixtures.js';

const dataDir = mkdtempSync(path.join(tmpdir(), 'pagelet-e2e-'));
const config = loadConfig({
  NODE_ENV: 'test',
  DATA_DIR: dataDir,
  BACKUP_DIR: path.join(dataDir, 'backups'),
  PORT: String(E2E_PORT),
  APP_SECRET: 'e2e-secret-'.padEnd(40, 'x'),
  SETUP_TOKEN: 'e2e-setup-token-0123456789',
});
const db = openDatabase(config.databaseFile);
await migrate(db, loadMigrations(MIGRATIONS_DIR));
completeSetup(db);
await createUser(db, { ...E2E_USER, role: 'owner', name: 'Owner' });

// The outside web for video lookups: one known YouTube video, nothing else.
const web = new Map<string, WebAnswer>();
const watch = `https://www.youtube.com/watch?v=${E2E_VIDEO.id}`;
web.set(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(watch)}`, {
  status: 200,
  body: JSON.stringify({ title: E2E_VIDEO.title }),
});
web.set(`https://i.ytimg.com/vi/${E2E_VIDEO.id}/maxresdefault.jpg`, {
  status: 200,
  type: 'image/jpeg',
  body: await sharp({
    create: { width: 1280, height: 720, channels: 3, background: { r: 40, g: 90, b: 140 } },
  })
    .jpeg()
    .toBuffer(),
});

const app = await buildApp({ config, db, webFetch: fakeFetch(web, []) });
await app.listen({ port: E2E_PORT, host: '127.0.0.1' });
console.warn(`e2e server ready on http://127.0.0.1:${E2E_PORT} (data in ${dataDir})`);
