/**
 * SQL for pages.
 *
 * VISIBLE is the single definition of "readers may see this page". Every
 * public query uses it, so drafts and future-scheduled pages can't leak
 * through one query that forgot a condition. Private spaces are filtered by
 * the public service, which knows who is reading.
 */
import type { Db } from '../../db/connection.js';

export const VISIBLE = `p.status = 'published' AND (p.publish_at IS NULL OR p.publish_at <= @now)`;

export interface PageSummary {
  id: number;
  spaceId: number;
  parentId: number | null;
  slug: string;
  position: number;
  title: string;
  status: 'draft' | 'published';
  publishAt: number | null;
  draftUpdatedAt: number;
  publishedAt: number | null;
}

export interface Page extends PageSummary {
  description: string;
  draftJson: string;
  publishedTitle: string | null;
  publishedDescription: string | null;
  publishedHtml: string | null;
  tocJson: string | null;
  readingMinutes: number | null;
  createdAt: number;
  updatedAt: number;
}

/** What readers see in sidebars and lists: published titles only. */
export interface VisiblePage {
  id: number;
  spaceId: number;
  parentId: number | null;
  slug: string;
  position: number;
  title: string;
  description: string;
  publishedAt: number;
}

export interface PublishedFields {
  title: string;
  description: string;
  json: string;
  html: string;
  tocJson: string;
  plainText: string;
  readingMinutes: number;
}

const SUMMARY_COLUMNS = `p.id, p.space_id AS spaceId, p.parent_id AS parentId, p.slug, p.position, p.title,
  p.status, p.publish_at AS publishAt, p.draft_updated_at AS draftUpdatedAt, p.published_at AS publishedAt`;

const VISIBLE_COLUMNS = `p.id, p.space_id AS spaceId, p.parent_id AS parentId, p.slug, p.position,
  p.published_title AS title, IFNULL(p.published_description, '') AS description,
  p.published_at AS publishedAt`;

export interface PagesRepository {
  create(
    page: { spaceId: number; parentId: number | null; slug: string; title: string; userId: number },
    now: number,
  ): number;
  findById(id: number): Page | undefined;
  listForSpace(spaceId: number): PageSummary[];
  listVisibleForSpace(spaceId: number, now: number): VisiblePage[];
  latestVisible(spaceIds: readonly number[], limit: number, now: number): VisiblePage[];
  slugTaken(spaceId: number, parentId: number | null, slug: string, exceptId?: number): boolean;
  updateMeta(
    id: number,
    fields: { title: string; slug: string; description: string },
    userId: number,
    now: number,
  ): void;
  saveDraft(
    id: number,
    draft: { title: string; description: string; json: string },
    userId: number,
    now: number,
  ): void;
  place(id: number, parentId: number | null, position: number, slug: string): void;
  setPosition(id: number, position: number): void;
  publish(id: number, fields: PublishedFields, userId: number, now: number): void;
  unpublish(id: number, userId: number, now: number): void;
  delete(id: number): void;
}

export function createPagesRepository(db: Db): PagesRepository {
  const q = {
    insert: db.prepare(
      `INSERT INTO pages (space_id, parent_id, slug, title, position, draft_updated_at, created_by, updated_by, created_at, updated_at)
       VALUES (@spaceId, @parentId, @slug, @title,
         (SELECT IFNULL(MAX(position) + 1, 0) FROM pages WHERE space_id = @spaceId AND parent_id IS @parentId),
         @now, @userId, @userId, @now, @now)`,
    ),
    byId: db.prepare<[number], Page>(
      `SELECT ${SUMMARY_COLUMNS}, p.description, p.draft_json AS draftJson,
         p.published_title AS publishedTitle, p.published_description AS publishedDescription,
         p.published_html AS publishedHtml, p.toc_json AS tocJson, p.reading_minutes AS readingMinutes,
         p.created_at AS createdAt, p.updated_at AS updatedAt
       FROM pages p WHERE p.id = ?`,
    ),
    forSpace: db.prepare<[number], PageSummary>(
      `SELECT ${SUMMARY_COLUMNS} FROM pages p WHERE p.space_id = ?`,
    ),
    visibleForSpace: db.prepare<{ spaceId: number; now: number }, VisiblePage>(
      `SELECT ${VISIBLE_COLUMNS} FROM pages p WHERE p.space_id = @spaceId AND ${VISIBLE}`,
    ),
    slugTaken: db.prepare<
      { spaceId: number; parentId: number | null; slug: string; exceptId: number },
      { n: number }
    >(
      `SELECT COUNT(*) AS n FROM pages
       WHERE space_id = @spaceId AND parent_id IS @parentId AND slug = @slug AND id <> @exceptId`,
    ),
    meta: db.prepare(
      `UPDATE pages SET title = @title, slug = @slug, description = @description,
         draft_updated_at = @now, updated_by = @userId, updated_at = @now WHERE id = @id`,
    ),
    draft: db.prepare(
      `UPDATE pages SET title = @title, description = @description, draft_json = @json,
         draft_updated_at = @now, updated_by = @userId, updated_at = @now
       WHERE id = @id`,
    ),
    place: db.prepare(
      'UPDATE pages SET parent_id = @parentId, position = @position, slug = @slug WHERE id = @id',
    ),
    position: db.prepare<[number, number]>('UPDATE pages SET position = ? WHERE id = ?'),
    publish: db.prepare(
      `UPDATE pages SET status = 'published', publish_at = NULL, published_title = @title,
         published_description = @description, published_json = @json, published_html = @html,
         toc_json = @tocJson, plain_text = @plainText, reading_minutes = @readingMinutes,
         published_at = @now, updated_by = @userId, updated_at = @now
       WHERE id = @id`,
    ),
    unpublish: db.prepare(
      `UPDATE pages SET status = 'draft', publish_at = NULL, updated_by = @userId, updated_at = @now WHERE id = @id`,
    ),
    delete: db.prepare<[number]>('DELETE FROM pages WHERE id = ?'),
  };

  return {
    create(page, now) {
      return Number(q.insert.run({ ...page, now }).lastInsertRowid);
    },
    findById: (id) => q.byId.get(id),
    listForSpace: (spaceId) => q.forSpace.all(spaceId),
    listVisibleForSpace: (spaceId, now) => q.visibleForSpace.all({ spaceId, now }),
    latestVisible(spaceIds, limit, now) {
      if (spaceIds.length === 0) return [];
      // Space ids are integers from our own database, so inlining them is safe.
      const ids = spaceIds.map((id) => Math.trunc(id)).join(',');
      return db
        .prepare<{ now: number; limit: number }, VisiblePage>(
          `SELECT ${VISIBLE_COLUMNS} FROM pages p
           WHERE p.space_id IN (${ids}) AND ${VISIBLE}
           ORDER BY p.published_at DESC LIMIT @limit`,
        )
        .all({ now, limit });
    },
    slugTaken: (spaceId, parentId, slug, exceptId = 0) =>
      (q.slugTaken.get({ spaceId, parentId, slug, exceptId })?.n ?? 0) > 0,
    updateMeta(id, fields, userId, now) {
      q.meta.run({ ...fields, id, userId, now });
    },
    saveDraft(id, draft, userId, now) {
      q.draft.run({ ...draft, id, userId, now });
    },
    place(id, parentId, position, slug) {
      q.place.run({ id, parentId, position, slug });
    },
    setPosition(id, position) {
      q.position.run(position, id);
    },
    publish(id, fields, userId, now) {
      q.publish.run({ ...fields, id, userId, now });
    },
    unpublish(id, userId, now) {
      q.unpublish.run({ id, userId, now });
    },
    delete(id) {
      q.delete.run(id);
    },
  };
}
