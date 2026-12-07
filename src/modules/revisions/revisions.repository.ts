/**
 * SQL for page revisions: a snapshot is saved every time a page is
 * published or scheduled, and only the most recent ones per page are kept.
 */
import type { Db } from '../../db/connection.js';

export const REVISIONS_KEPT = 50;

export interface RevisionSummary {
  id: number;
  pageId: number;
  title: string;
  createdAt: number;
  /** Null when the person who published it has since been removed. */
  authorName: string | null;
}

export interface Revision extends RevisionSummary {
  description: string;
  contentJson: string;
}

export interface RevisionsRepository {
  add(
    revision: {
      pageId: number;
      title: string;
      description: string;
      contentJson: string;
      userId: number;
    },
    now: number,
  ): void;
  /** Deletes all but the newest REVISIONS_KEPT revisions of a page. */
  prune(pageId: number): void;
  count(pageId: number): number;
  /** Newest first. */
  list(pageId: number): RevisionSummary[];
  findById(id: number): Revision | undefined;
}

const SUMMARY_COLUMNS = `r.id, r.page_id AS pageId, r.title, r.created_at AS createdAt,
  u.name AS authorName`;

export function createRevisionsRepository(db: Db): RevisionsRepository {
  const insert = db.prepare(
    `INSERT INTO page_revisions (page_id, title, description, content_json, created_by, created_at)
     VALUES (@pageId, @title, @description, @contentJson, @userId, @now)`,
  );
  const prune = db.prepare<[number, number, number]>(
    `DELETE FROM page_revisions WHERE page_id = ? AND id NOT IN (
       SELECT id FROM page_revisions WHERE page_id = ? ORDER BY created_at DESC, id DESC LIMIT ?)`,
  );
  const count = db.prepare<[number], { n: number }>(
    'SELECT COUNT(*) AS n FROM page_revisions WHERE page_id = ?',
  );
  const list = db.prepare<[number], RevisionSummary>(
    `SELECT ${SUMMARY_COLUMNS} FROM page_revisions r LEFT JOIN users u ON u.id = r.created_by
     WHERE r.page_id = ? ORDER BY r.created_at DESC, r.id DESC`,
  );
  const byId = db.prepare<[number], Revision>(
    `SELECT ${SUMMARY_COLUMNS}, r.description, r.content_json AS contentJson
     FROM page_revisions r LEFT JOIN users u ON u.id = r.created_by WHERE r.id = ?`,
  );

  return {
    add(revision, now) {
      insert.run({ ...revision, now });
    },
    prune(pageId) {
      prune.run(pageId, pageId, REVISIONS_KEPT);
    },
    count: (pageId) => count.get(pageId)?.n ?? 0,
    list: (pageId) => list.all(pageId),
    findById: (id) => byId.get(id),
  };
}
