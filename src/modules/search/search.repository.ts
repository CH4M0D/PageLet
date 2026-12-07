/**
 * Full-text search over published pages (the pages_fts index, kept in step
 * with the pages table by triggers in the first migration).
 *
 * Only VISIBLE pages are returned; the search service then drops pages the
 * reader may not see for other reasons (private space, hidden parent).
 */
import type { Db } from '../../db/connection.js';
import { VISIBLE } from '../pages/pages.repository.js';

/** Marks around matched words in snippets; control characters never typed in content. */
export const MATCH_START = '\u0002';
export const MATCH_END = '\u0003';

export interface SearchHit {
  id: number;
  /** Plain text with matches between MATCH_START and MATCH_END. */
  snippet: string;
}

export interface SearchRepository {
  search(match: string, now: number, limit: number): SearchHit[];
}

export function createSearchRepository(db: Db): SearchRepository {
  // Title matches count most, then the description, then the text.
  // snippet(…, -1, …) takes the excerpt from whichever column matches best.
  const query = db.prepare<{ match: string; now: number; limit: number }, SearchHit>(
    `SELECT p.id,
       snippet(pages_fts, -1, char(2), char(3), '…', 16) AS snippet
     FROM pages_fts
     JOIN pages p ON p.id = pages_fts.rowid
     WHERE pages_fts MATCH @match AND ${VISIBLE}
     ORDER BY bm25(pages_fts, 10.0, 4.0, 1.0)
     LIMIT @limit`,
  );
  return {
    search: (match, now, limit) => query.all({ match, now, limit }),
  };
}

/**
 * Turns what someone typed into a safe FTS5 query: every word must appear,
 * and the last one may be unfinished ("perm" finds "permissions"). Quotes and
 * operators are dropped, so no input can cause a syntax error.
 */
export function toMatchQuery(input: string): string | undefined {
  // \p{M}: combining marks, e.g. the vowel signs in Sinhala or Hindi words.
  const words = (input.match(/[\p{L}\p{M}\p{N}_]+/gu) ?? []).slice(0, 8);
  if (words.length === 0) return undefined;
  return words.map((word, i) => `"${word}"${i === words.length - 1 ? '*' : ''}`).join(' ');
}
