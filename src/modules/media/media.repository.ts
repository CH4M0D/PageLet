/**
 * SQL for the media library and for page_media, the record of which pages
 * use which images.
 */
import type { Db } from '../../db/connection.js';
import type { ImageMime } from './image-type.js';

export interface Media {
  id: number;
  filename: string;
  originalName: string;
  mime: ImageMime;
  size: number;
  width: number;
  height: number;
  alt: string;
  uploadedBy: number | null;
  createdAt: number;
  /** How many pages use this image (draft or published). */
  useCount: number;
}

export interface NewMedia {
  filename: string;
  originalName: string;
  mime: ImageMime;
  size: number;
  width: number;
  height: number;
  alt: string;
  uploadedBy: number;
}

export interface MediaUse {
  pageId: number;
  title: string;
  spaceTitle: string;
}

export interface MediaRepository {
  create(media: NewMedia, now: number): number;
  findById(id: number): Media | undefined;
  /** Newest first; `query` matches the original file name or the alt text. */
  list(query: string, limit: number, offset: number): Media[];
  count(query: string): number;
  totals(): { count: number; bytes: number };
  setAlt(id: number, alt: string): void;
  delete(id: number): void;
  usedBy(id: number): MediaUse[];
  /**
   * Replaces the list of images a page uses: draft from its draft,
   * published from what readers see. Unknown names are ignored.
   */
  setPageUsage(
    pageId: number,
    usage: { draft: readonly string[]; published: readonly string[] },
  ): void;
  /** Pages whose published version uses this file. */
  publishedPageIds(filename: string): number[];
  exists(filename: string): boolean;
}

const COLUMNS = `m.id, m.filename, m.original_name AS originalName, m.mime, m.size, m.width,
  m.height, m.alt, m.uploaded_by AS uploadedBy, m.created_at AS createdAt,
  (SELECT COUNT(*) FROM page_media pm WHERE pm.media_id = m.id) AS useCount`;

/** LIKE pattern for a search; % and _ typed by the user match themselves. */
const likePattern = (query: string): string => `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

const MATCHES = `(@pattern = '%%' OR m.original_name LIKE @pattern ESCAPE '\\'
  OR m.alt LIKE @pattern ESCAPE '\\')`;

export function createMediaRepository(db: Db): MediaRepository {
  const q = {
    insert: db.prepare<NewMedia & { now: number }>(
      `INSERT INTO media (filename, original_name, mime, size, width, height, alt, uploaded_by, created_at)
       VALUES (@filename, @originalName, @mime, @size, @width, @height, @alt, @uploadedBy, @now)`,
    ),
    byId: db.prepare<[number], Media>(`SELECT ${COLUMNS} FROM media m WHERE m.id = ?`),
    list: db.prepare<{ pattern: string; limit: number; offset: number }, Media>(
      `SELECT ${COLUMNS} FROM media m WHERE ${MATCHES}
       ORDER BY m.created_at DESC, m.id DESC LIMIT @limit OFFSET @offset`,
    ),
    count: db.prepare<{ pattern: string }, { n: number }>(
      `SELECT COUNT(*) AS n FROM media m WHERE ${MATCHES}`,
    ),
    totals: db.prepare<[], { count: number; bytes: number }>(
      'SELECT COUNT(*) AS count, IFNULL(SUM(size), 0) AS bytes FROM media',
    ),
    setAlt: db.prepare<[string, number]>('UPDATE media SET alt = ? WHERE id = ?'),
    delete: db.prepare<[number]>('DELETE FROM media WHERE id = ?'),
    usedBy: db.prepare<[number], MediaUse>(
      `SELECT p.id AS pageId, p.title, s.title AS spaceTitle
       FROM page_media pm JOIN pages p ON p.id = pm.page_id JOIN spaces s ON s.id = p.space_id
       WHERE pm.media_id = ? ORDER BY s.title, p.title`,
    ),
    clearUsage: db.prepare<[number]>('DELETE FROM page_media WHERE page_id = ?'),
    addUsage: db.prepare<[number, number, string]>(
      `INSERT INTO page_media (page_id, media_id, published)
       SELECT ?, id, ? FROM media WHERE filename = ?
       ON CONFLICT (page_id, media_id) DO UPDATE SET published = MAX(published, excluded.published)`,
    ),
    exists: db.prepare<[string], { n: number }>(
      'SELECT COUNT(*) AS n FROM media WHERE filename = ?',
    ),
    publishedPages: db.prepare<[string], { pageId: number }>(
      `SELECT pm.page_id AS pageId FROM page_media pm JOIN media m ON m.id = pm.media_id
       WHERE m.filename = ? AND pm.published = 1`,
    ),
  };

  return {
    create: (media, now) => Number(q.insert.run({ ...media, now }).lastInsertRowid),
    findById: (id) => q.byId.get(id),
    list: (query, limit, offset) => q.list.all({ pattern: likePattern(query), limit, offset }),
    count: (query) => q.count.get({ pattern: likePattern(query) })?.n ?? 0,
    totals: () => q.totals.get() ?? { count: 0, bytes: 0 },
    setAlt: (id, alt) => {
      q.setAlt.run(alt, id);
    },
    delete: (id) => {
      q.delete.run(id);
    },
    usedBy: (id) => q.usedBy.all(id),
    setPageUsage: (pageId, usage) => {
      // Callers already run inside the page save's transaction.
      q.clearUsage.run(pageId);
      for (const filename of usage.published) q.addUsage.run(pageId, 1, filename);
      for (const filename of usage.draft) q.addUsage.run(pageId, 0, filename);
    },
    publishedPageIds: (filename) => q.publishedPages.all(filename).map((row) => row.pageId),
    exists: (filename) => (q.exists.get(filename)?.n ?? 0) > 0,
  };
}
