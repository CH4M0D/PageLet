/**
 * SQL for the system module: low-level checks on the database itself.
 */
import type { Db } from '../../db/connection.js';

export interface SystemRepository {
  /** Throws if the database can't answer a trivial query. */
  ping(): void;
}

export function createSystemRepository(db: Db): SystemRepository {
  const ping = db.prepare('SELECT 1');
  return {
    ping() {
      ping.get();
    },
  };
}
