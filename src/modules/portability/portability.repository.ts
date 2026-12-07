/**
 * SQL that export and import need beyond what the other modules offer: all
 * redirects, whether the site is empty, and keeping a page's dates.
 */
import type { Db } from '../../db/connection.js';

export interface PortabilityRepository {
  /** Every redirect: old path → page id. */
  redirects(): { fromPath: string; pageId: number }[];
  addRedirect(fromPath: string, pageId: number, now: number): void;
  /** True when there are no spaces and no images, so an import can't mix with anything. */
  isEmpty(): boolean;
  /**
   * Gives an imported page the dates it had: created, and (if it is live)
   * published. `draftToo` also dates the draft, so the page doesn't look
   * "changed since publishing".
   */
  keepDates(
    pageId: number,
    dates: { createdAt?: number | undefined; publishedAt?: number | undefined; draftToo: boolean },
  ): void;
}

export function createPortabilityRepository(db: Db): PortabilityRepository {
  const q = {
    redirects: db.prepare<[], { fromPath: string; pageId: number }>(
      'SELECT from_path AS fromPath, page_id AS pageId FROM redirects ORDER BY from_path',
    ),
    addRedirect: db.prepare<[string, number, number]>(
      'INSERT OR IGNORE INTO redirects (from_path, page_id, created_at) VALUES (?, ?, ?)',
    ),
    isEmpty: db.prepare<[], { spaces: number; media: number }>(
      'SELECT (SELECT COUNT(*) FROM spaces) AS spaces, (SELECT COUNT(*) FROM media) AS media',
    ),
    created: db.prepare<{ id: number; at: number }>(
      'UPDATE pages SET created_at = @at WHERE id = @id',
    ),
    published: db.prepare<{ id: number; at: number }>(
      'UPDATE pages SET published_at = @at, updated_at = MAX(updated_at, @at) WHERE id = @id',
    ),
    draft: db.prepare<{ id: number; at: number }>(
      'UPDATE pages SET draft_updated_at = @at, updated_at = @at WHERE id = @id',
    ),
    revision: db.prepare<{ id: number; at: number }>(
      'UPDATE page_revisions SET created_at = @at WHERE page_id = @id',
    ),
  };

  return {
    redirects: () => q.redirects.all(),

    addRedirect(fromPath, pageId, now) {
      q.addRedirect.run(fromPath, pageId, now);
    },

    isEmpty() {
      const row = q.isEmpty.get();
      return row?.spaces === 0 && row.media === 0;
    },

    keepDates(pageId, dates) {
      if (dates.createdAt !== undefined) q.created.run({ id: pageId, at: dates.createdAt });
      if (dates.publishedAt === undefined) return;
      q.published.run({ id: pageId, at: dates.publishedAt });
      q.revision.run({ id: pageId, at: dates.publishedAt });
      if (dates.draftToo) q.draft.run({ id: pageId, at: dates.publishedAt });
    },
  };
}
