/**
 * Runtime configuration, read once at startup from environment variables.
 *
 * Self-hosters never edit config files: the installer writes `.env` and
 * everything else is changed in the admin UI (stored in the `settings` table).
 * This module only covers what must be known before the database is open.
 * Invalid values stop the app with a plain-English list of what to fix.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

/** "true"/"false"-style env flags. `z.coerce.boolean()` would read "false" as true. */
const envFlag = z
  .enum(['true', 'false', '1', '0', 'yes', 'no', 'on', 'off'])
  .transform((value) => ['true', '1', 'yes', 'on'].includes(value));

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  HOST: z.string().min(1).default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  /** Where the SQLite database and uploaded media live. */
  DATA_DIR: z.string().min(1).default('./data'),
  /** Where backup archives are written. */
  BACKUP_DIR: z.string().min(1).default('./backups'),
  /** The public address of the site, e.g. https://docs.example.com. Used for absolute links. */
  PUBLIC_URL: z.url({ protocol: /^https?$/ }).optional(),
  /** Secret used to sign cookies and encrypt stored SMTP passwords. */
  APP_SECRET: z.string().min(32, 'must be at least 32 characters').optional(),
  /** One-time token that protects the first-run setup wizard. */
  SETUP_TOKEN: z.string().min(16, 'must be at least 16 characters').optional(),
  /** Set when running behind a reverse proxy, so client IPs come from X-Forwarded-For. */
  TRUST_PROXY: envFlag.default(false),
  /** The installer's "back up every day?" answer; the Backups screen can change it later. */
  AUTO_BACKUPS: envFlag.default(true),
  /**
   * Something starts the app again when it exits (Docker does; the image sets
   * this). Then a restore can restart the app by itself.
   */
  DOCSITE_SUPERVISED: envFlag.default(false),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  /** The country database for visitor statistics; the image carries one. */
  GEOIP_FILE: z.string().min(1).optional(),
});

export interface Config {
  env: 'development' | 'production' | 'test';
  isProduction: boolean;
  host: string;
  port: number;
  dataDir: string;
  backupDir: string;
  databaseFile: string;
  /** Uploaded images (inside dataDir, so backups take them along). */
  mediaDir: string;
  publicUrl: string | undefined;
  appSecret: string | undefined;
  setupToken: string | undefined;
  trustProxy: boolean;
  autoBackups: boolean;
  supervised: boolean;
  logLevel: z.infer<typeof EnvSchema>['LOG_LEVEL'];
  /** Country database (.mmdb). Without it, visitor countries show as unknown. */
  geoipFile: string;
}

export class ConfigError extends Error {
  constructor(readonly problems: string[]) {
    super(`Configuration problems:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.name = 'ConfigError';
  }
}

export function loadConfig(env: NodeJS.ProcessEnv): Config {
  // Treat empty strings as "not set", which is how compose passes unset variables.
  const cleaned = Object.fromEntries(Object.entries(env).filter(([, value]) => value !== ''));
  const parsed = EnvSchema.safeParse(cleaned);
  if (!parsed.success) {
    throw new ConfigError(
      parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    );
  }
  const e = parsed.data;

  if (e.NODE_ENV === 'production' && !e.APP_SECRET) {
    throw new ConfigError([
      'APP_SECRET: is required in production. The installer creates one; if you run docsite by hand, set it to a long random string.',
    ]);
  }

  const dataDir = path.resolve(e.DATA_DIR);
  return {
    env: e.NODE_ENV,
    isProduction: e.NODE_ENV === 'production',
    host: e.HOST,
    port: e.PORT,
    dataDir,
    backupDir: path.resolve(e.BACKUP_DIR),
    databaseFile: path.join(dataDir, 'docsite.db'),
    mediaDir: path.join(dataDir, 'media'),
    publicUrl: e.PUBLIC_URL?.replace(/\/+$/, ''),
    appSecret: e.APP_SECRET,
    setupToken: e.SETUP_TOKEN,
    trustProxy: e.TRUST_PROXY,
    autoBackups: e.AUTO_BACKUPS,
    supervised: e.DOCSITE_SUPERVISED,
    logLevel: e.LOG_LEVEL,
    geoipFile: e.GEOIP_FILE
      ? path.resolve(e.GEOIP_FILE)
      : fileURLToPath(new URL('../geoip/dbip-country-lite.mmdb', import.meta.url)),
  };
}
