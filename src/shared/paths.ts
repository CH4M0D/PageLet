/**
 * Absolute paths to files the server reads at runtime.
 *
 * This file sits at src/shared/paths.ts in development and dist/shared/paths.js
 * in production. Both are two levels below the project root, so the same
 * relative URLs work in both places.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The project root (contains package.json and client/). */
export const ROOT_DIR = fileURLToPath(new URL('../../', import.meta.url));

/** The code root: src/ in development, dist/ in production. */
export const CODE_DIR = fileURLToPath(new URL('../', import.meta.url));

export const VIEWS_DIR = fileURLToPath(new URL('../views/', import.meta.url));
export const MIGRATIONS_DIR = fileURLToPath(new URL('../db/migrations/', import.meta.url));
export const CLIENT_STYLES_DIR = fileURLToPath(new URL('../../client/styles/', import.meta.url));
/** Built, content-hashed client files (see scripts/build-client.ts). */
export const ASSETS_DIR = fileURLToPath(new URL('../../dist/assets/', import.meta.url));

/** The app version from package.json, shown in /healthz and the admin System page. */
export const APP_VERSION: string = (() => {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as {
    version?: unknown;
  };
  return typeof pkg.version === 'string' ? pkg.version : '0.0.0';
})();
