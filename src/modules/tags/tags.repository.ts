/**
 * SQL for tags. A tag exists only while some page uses it: setting a page's
 * tags removes tags that no page has any more.
 */
import type { Db } from '../../db/connection.js';

export interface Tag {
  id: number;
  name: string;
  slug: string;
}

export interface TagsRepository {
  forPage(pageId: number): Tag[];
  /** Replaces a page's tags. Names are kept as first written for each slug. */
  setForPage(pageId: number, tags: readonly { name: string; slug: string }[]): void;
  findBySlug(slug: string): Tag | undefined;
  pageIds(tagId: number): number[];
}

export function createTagsRepository(db: Db): TagsRepository {
  const q = {
    forPage: db.prepare<[number], Tag>(
      `SELECT t.id, t.name, t.slug FROM tags t
       JOIN page_tags pt ON pt.tag_id = t.id
       WHERE pt.page_id = ? ORDER BY t.name COLLATE NOCASE`,
    ),
    clear: db.prepare<[number]>('DELETE FROM page_tags WHERE page_id = ?'),
    upsert: db.prepare<{ name: string; slug: string }, { id: number }>(
      `INSERT INTO tags (name, slug) VALUES (@name, @slug)
       ON CONFLICT (slug) DO UPDATE SET slug = excluded.slug
       RETURNING id`,
    ),
    link: db.prepare<[number, number]>(
      'INSERT OR IGNORE INTO page_tags (page_id, tag_id) VALUES (?, ?)',
    ),
    prune: db.prepare(
      'DELETE FROM tags WHERE NOT EXISTS (SELECT 1 FROM page_tags WHERE tag_id = tags.id)',
    ),
    bySlug: db.prepare<[string], Tag>('SELECT id, name, slug FROM tags WHERE slug = ?'),
    pageIds: db.prepare<[number], { pageId: number }>(
      'SELECT page_id AS pageId FROM page_tags WHERE tag_id = ?',
    ),
  };

  return {
    forPage: (pageId) => q.forPage.all(pageId),
    setForPage: db.transaction(
      (pageId: number, tags: readonly { name: string; slug: string }[]) => {
        q.clear.run(pageId);
        for (const tag of tags) {
          const row = q.upsert.get(tag);
          if (row) q.link.run(pageId, row.id);
        }
        q.prune.run();
      },
    ),
    findBySlug: (slug) => q.bySlug.get(slug),
    pageIds: (tagId) => q.pageIds.all(tagId).map((row) => row.pageId),
  };
}
