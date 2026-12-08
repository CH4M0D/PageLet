/**
 * Builds a fully wired app on a fresh, migrated in-memory database.
 * Each call is isolated, so tests can run in parallel without sharing state.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';
import { loadConfig, type Config } from '../../src/config.js';
import { openDatabase, type Db } from '../../src/db/connection.js';
import { loadMigrations, migrate } from '../../src/db/migrate.js';
import { hashPassword } from '../../src/modules/auth/password.js';
import type { OutgoingMail } from '../../src/modules/email/email.service.js';
import type { WebFetch } from '../../src/modules/media/video-lookup.js';
import { createUsersRepository } from '../../src/modules/users/users.repository.js';
import { MIGRATIONS_DIR } from '../../src/shared/paths.js';
import { fixedClock } from '../../src/shared/time.js';
import type { Role, User } from '../../src/shared/types.js';

export const TEST_SETUP_TOKEN = 'test-setup-token-0123456789';
export const TEST_ORIGIN = 'http://localhost:80';
export const START_TIME = Date.UTC(2026, 0, 15, 12, 0, 0);

/** Visitor countries in tests, by IP address (documentation ranges, RFC 5737). */
export const TEST_COUNTRIES: Readonly<Record<string, string>> = {
  '203.0.113.1': 'DE',
  '203.0.113.2': 'DE',
  '198.51.100.1': 'JP',
};

export function testConfig(overrides: NodeJS.ProcessEnv = {}): Config {
  return loadConfig({
    NODE_ENV: 'test',
    DATA_DIR: './data-test',
    SETUP_TOKEN: TEST_SETUP_TOKEN,
    APP_SECRET: 'test-secret-'.padEnd(40, 'x'),
    ...overrides,
  });
}

export async function createTestDb(): Promise<Db> {
  const db = openDatabase(':memory:');
  await migrate(db, loadMigrations(MIGRATIONS_DIR));
  return db;
}

export async function createUser(
  db: Db,
  user: { email: string; password: string; role?: Role; name?: string },
): Promise<User> {
  return createUsersRepository(db).create(
    {
      email: user.email,
      name: user.name ?? 'Test User',
      role: user.role ?? 'editor',
      passwordHash: await hashPassword(user.password),
    },
    START_TIME,
  );
}

/** Marks setup as done, as if the wizard had been completed. */
export function completeSetup(db: Db): void {
  db.prepare(
    "INSERT INTO settings (key, value, updated_at) VALUES ('setup.completedAt', ?, ?)",
  ).run(String(START_TIME), START_TIME);
}

export interface TestApp {
  app: FastifyInstance;
  config: Config;
  db: Db;
  clock: ReturnType<typeof fixedClock>;
  /** Every email the app sent. */
  outbox: OutgoingMail[];
  /** Make the next sends fail with this message (null: succeed). */
  failMail: { message: string | null };
  /**
   * The outside web, as the app sees it: URL → answer. Any other URL fails
   * as if the network were down. Nothing in tests reaches the real internet.
   */
  web: Map<string, WebAnswer>;
  /** Every URL the app asked for, in order. */
  webRequests: string[];
  /** How many times the app asked to be restarted (e.g. to apply a restore). */
  restarts: { count: number };
}

export interface WebAnswer {
  status: number;
  body: string | Buffer;
  type?: string;
}

/** A fetch that answers from `web` and records each request. */
export function fakeFetch(web: Map<string, WebAnswer>, requests: string[]): WebFetch {
  return (url, init) => {
    requests.push(url);
    if (init.redirect !== 'error') return Promise.reject(new Error('redirects must be refused'));
    const answer = web.get(url);
    if (!answer) return Promise.reject(new TypeError('fetch failed'));
    return Promise.resolve(
      new Response(typeof answer.body === 'string' ? answer.body : new Uint8Array(answer.body), {
        status: answer.status,
        headers: { 'content-type': answer.type ?? 'application/json' },
      }),
    );
  };
}

/** SMTP settings that turn email on in tests (mail goes to the outbox). */
export const TEST_SMTP = {
  host: 'smtp.example.com',
  port: 587,
  security: 'starttls',
  username: '',
  password: '',
  fromAddress: 'docs@example.com',
  fromName: '',
};

export async function createTestApp(
  options: {
    setupComplete?: boolean;
    settings?: Record<string, unknown>;
    env?: NodeJS.ProcessEnv;
  } = {},
): Promise<TestApp> {
  const db = await createTestDb();
  if (options.setupComplete ?? true) completeSetup(db);
  // Stored before the app starts, because settings are cached once read.
  for (const [key, value] of Object.entries(options.settings ?? {})) {
    db.prepare('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)').run(
      key,
      JSON.stringify(value),
      START_TIME,
    );
  }
  const clock = fixedClock(START_TIME);
  // Uploaded images go to a fresh temporary folder, removed when the app closes.
  const dataDir = mkdtempSync(path.join(tmpdir(), 'docsite-test-'));
  const config = testConfig({
    DATA_DIR: dataDir,
    BACKUP_DIR: path.join(dataDir, 'backups'),
    ...options.env,
  });
  const restarts = { count: 0 };
  const outbox: OutgoingMail[] = [];
  const failMail: { message: string | null } = { message: null };
  const web = new Map<string, WebAnswer>();
  const webRequests: string[] = [];
  const app = await buildApp({
    config,
    db,
    clock,
    webFetch: fakeFetch(web, webRequests),
    countryLookup: (ip) => TEST_COUNTRIES[ip],
    requestRestart: () => {
      restarts.count += 1;
    },
    mailTransport: () => ({
      send: (mail) => {
        if (failMail.message !== null) return Promise.reject(new Error(failMail.message));
        outbox.push(mail);
        return Promise.resolve();
      },
    }),
  });
  app.addHook('onClose', async () => {
    rmSync(dataDir, { recursive: true, force: true });
  });
  return { app, config, db, clock, outbox, failMail, web, webRequests, restarts };
}
