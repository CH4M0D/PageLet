/**
 * Builds a fully wired app on a fresh, migrated in-memory database.
 * Each call is isolated, so tests can run in parallel without sharing state.
 */
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { loadConfig, type Config } from '../../src/config.js';
import { openDatabase, type Db } from '../../src/db/connection.js';
import { loadMigrations, migrate } from '../../src/db/migrate.js';
import { MIGRATIONS_DIR } from '../../src/shared/paths.js';

export function testConfig(overrides: NodeJS.ProcessEnv = {}): Config {
  return loadConfig({ NODE_ENV: 'test', DATA_DIR: './data-test', ...overrides });
}

export async function createTestDb(): Promise<Db> {
  const db = openDatabase(':memory:');
  await migrate(db, loadMigrations(MIGRATIONS_DIR));
  return db;
}

export async function createTestApp(): Promise<{ app: FastifyInstance; db: Db }> {
  const db = await createTestDb();
  const app = await buildApp({ config: testConfig(), db });
  return { app, db };
}
