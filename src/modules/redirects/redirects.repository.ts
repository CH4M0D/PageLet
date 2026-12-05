/**
 * SQL for redirects: old public paths of pages that were renamed or moved.
 */
import type { Db } from '../../db/connection.js';

export interface RedirectsRepository {
  /** Points `fromPath` at a page, replacing any older redirect from the same path. */
  save(fromPath: string, pageId: number, now: number): void;
  find(fromPath: string): number | undefined;
}

export function createRedirectsRepository(db: Db): RedirectsRepository {
  const upsert = db.prepare<[string, number, number]>(
    `INSERT INTO redirects (from_path, page_id, created_at) VALUES (?, ?, ?)
     ON CONFLICT (from_path) DO UPDATE SET page_id = excluded.page_id, created_at = excluded.created_at`,
  );
  const find = db.prepare<[string], { page_id: number }>(
    'SELECT page_id FROM redirects WHERE from_path = ?',
  );

  return {
    save(fromPath, pageId, now) {
      upsert.run(fromPath, pageId, now);
    },
    find: (fromPath) => find.get(fromPath)?.page_id,
  };
}
