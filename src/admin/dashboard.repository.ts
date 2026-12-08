/**
 * Counts used by the dashboard's "Getting started" checklist, and whether a
 * person has closed it.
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
  checklistHidden(userId: number): boolean;
  setChecklistHidden(userId: number, hidden: boolean): void;
}

export function createDashboardRepository(db: Db): DashboardRepository {
  const query = db.prepare<[], DashboardCounts>(
    `SELECT
       (SELECT COUNT(*) FROM spaces) AS spaces,
       (SELECT COUNT(*) FROM pages WHERE status = 'published') AS publishedPages,
       (SELECT COUNT(*) FROM users) AS users,
       (SELECT COUNT(*) FROM backups WHERE status = 'ok') AS successfulBackups`,
  );
  const hidden = db.prepare<[number], { hidden: number }>(
    'SELECT checklist_hidden AS hidden FROM users WHERE id = ?',
  );
  const setHidden = db.prepare<[number, number]>(
    'UPDATE users SET checklist_hidden = ? WHERE id = ?',
  );
  return {
    counts: () => query.get() ?? { spaces: 0, publishedPages: 0, users: 0, successfulBackups: 0 },
    checklistHidden: (userId) => hidden.get(userId)?.hidden === 1,
    setChecklistHidden(userId, value) {
      setHidden.run(value ? 1 : 0, userId);
    },
  };
}
