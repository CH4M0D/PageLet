/**
 * Checks the database rules that the schema itself enforces, so services can
 * rely on them: unique slugs per parent, cascades, and the search index
 * staying in sync with published content.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db/connection.js';
import { createTestDb } from '../helpers/app.js';

let db: Db;
beforeEach(async () => {
  db = await createTestDb();
  db.prepare(
    "INSERT INTO spaces (id, title, slug, created_at, updated_at) VALUES (1, 'Guides', 'guides', 0, 0)",
  ).run();
});

function insertPage(id: number, slug: string, parentId: number | null = null): void {
  db.prepare(
    `INSERT INTO pages (id, space_id, parent_id, slug, title, draft_updated_at, created_at, updated_at)
     VALUES (?, 1, ?, ?, ?, 0, 0, 0)`,
  ).run(id, parentId, slug, slug);
}

function search(term: string): number[] {
  return (
    db.prepare('SELECT rowid FROM pages_fts WHERE pages_fts MATCH ? ORDER BY rowid').all(term) as {
      rowid: number;
    }[]
  ).map((row) => row.rowid);
}

describe('pages schema', () => {
  it('rejects duplicate slugs at the top level, where parent_id is NULL', () => {
    insertPage(1, 'intro');
    expect(() => {
      insertPage(2, 'intro');
    }).toThrow(/UNIQUE/);
  });

  it('allows the same slug under different parents', () => {
    insertPage(1, 'linux');
    insertPage(2, 'windows');
    insertPage(3, 'setup', 1);
    expect(() => {
      insertPage(4, 'setup', 2);
    }).not.toThrow();
    expect(() => {
      insertPage(5, 'setup', 1);
    }).toThrow(/UNIQUE/);
  });

  it('deletes child pages with their parent, and pages with their space', () => {
    insertPage(1, 'parent');
    insertPage(2, 'child', 1);
    db.prepare('DELETE FROM pages WHERE id = 1').run();
    expect(db.prepare('SELECT COUNT(*) AS n FROM pages').get()).toEqual({ n: 0 });

    insertPage(3, 'again');
    db.prepare('DELETE FROM spaces WHERE id = 1').run();
    expect(db.prepare('SELECT COUNT(*) AS n FROM pages').get()).toEqual({ n: 0 });
  });

  it('rejects values of the wrong type (STRICT tables)', () => {
    expect(() =>
      db
        .prepare(
          "INSERT INTO spaces (title, slug, created_at, updated_at) VALUES ('x', 'x', 'yesterday', 0)",
        )
        .run(),
    ).toThrow();
  });
});

describe('pages_fts', () => {
  it('indexes only published text and follows updates and deletes', () => {
    insertPage(1, 'perms');
    db.prepare("UPDATE pages SET title = 'chmod draft' WHERE id = 1").run();
    expect(search('chmod')).toEqual([]);

    db.prepare(
      "UPDATE pages SET published_title = 'File permissions', plain_text = 'Use chmod 755' WHERE id = 1",
    ).run();
    expect(search('chmod')).toEqual([1]);

    db.prepare("UPDATE pages SET plain_text = 'Use umask instead' WHERE id = 1").run();
    expect(search('chmod')).toEqual([]);
    expect(search('umask')).toEqual([1]);

    db.prepare('DELETE FROM pages WHERE id = 1').run();
    expect(search('umask')).toEqual([]);
  });

  it('matches words regardless of accents', () => {
    insertPage(1, 'cafe');
    db.prepare("UPDATE pages SET published_title = 'Café setup' WHERE id = 1").run();
    expect(search('cafe')).toEqual([1]);
  });
});
