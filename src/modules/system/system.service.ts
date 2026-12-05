/**
 * Health of the running app. Used by Docker's HEALTHCHECK, by the installer
 * (to know when the site is up) and by `docsite update` (to decide whether
 * to roll back). Later it also powers the admin System page.
 */
import type { SystemRepository } from './system.repository.js';

export interface Health {
  ok: boolean;
  version: string;
  database: 'ok' | 'error';
}

export interface SystemService {
  health(): Health;
}

export interface SystemServiceDeps {
  repository: SystemRepository;
  version: string;
  onDatabaseError?: (error: unknown) => void;
}

export function createSystemService(deps: SystemServiceDeps): SystemService {
  return {
    health() {
      try {
        deps.repository.ping();
        return { ok: true, version: deps.version, database: 'ok' };
      } catch (error) {
        deps.onDatabaseError?.(error);
        return { ok: false, version: deps.version, database: 'error' };
      }
    },
  };
}
