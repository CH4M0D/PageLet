/**
 * Counts used by the dashboard's "Getting started" checklist.
 */
import type { Db } from '../db/connection.js';

export interface DashboardCounts {
  spaces: number;
  publishedPages: number;
  users: number;
  successfulBackups: number;
}

export interface DashboardRepository {
  counts(): DashboardCounts;
}

export function createDashboardRepository(db: Db): DashboardRepository {
  const query = db.prepare<[], DashboardCounts>(
    `SELECT
       (SELECT COUNT(*) FROM spaces) AS spaces,
       (SELECT COUNT(*) FROM pages WHERE status = 'published') AS publishedPages,
       (SELECT COUNT(*) FROM users) AS users,
       (SELECT COUNT(*) FROM backups WHERE status = 'ok') AS successfulBackups`,
  );
  return {
    counts: () => query.get() ?? { spaces: 0, publishedPages: 0, users: 0, successfulBackups: 0 },
  };
}
