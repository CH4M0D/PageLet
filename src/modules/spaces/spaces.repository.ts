/**
 * SQL for spaces: the top-level sections of a site (e.g. "Guides", "CTF").
 */
import type { Db } from '../../db/connection.js';

export type SpaceVisibility = 'public' | 'private';

export interface Space {
  id: number;
  title: string;
  slug: string;
  description: string;
  icon: string | null;
  position: number;
  visibility: SpaceVisibility;
  createdAt: number;
  updatedAt: number;
}

export interface SpaceFields {
  title: string;
  slug: string;
  description: string;
  icon: string | null;
  visibility: SpaceVisibility;
}

interface SpaceRow {
  id: number;
  title: string;
  slug: string;
  description: string;
  icon: string | null;
  position: number;
  visibility: SpaceVisibility;
  created_at: number;
  updated_at: number;
}

const toSpace = (row: SpaceRow): Space => ({
  id: row.id,
  title: row.title,
  slug: row.slug,
  description: row.description,
  icon: row.icon,
  position: row.position,
  visibility: row.visibility,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export interface SpacesRepository {
  list(): Space[];
  findById(id: number): Space | undefined;
  findBySlug(slug: string): Space | undefined;
  create(fields: SpaceFields, now: number): Space;
  update(id: number, fields: SpaceFields, now: number): void;
  delete(id: number): void;
  setPositions(orderedIds: readonly number[]): void;
  pageCounts(): Map<number, number>;
}

export function createSpacesRepository(db: Db): SpacesRepository {
  const q = {
    list: db.prepare<[], SpaceRow>('SELECT * FROM spaces ORDER BY position, id'),
    byId: db.prepare<[number], SpaceRow>('SELECT * FROM spaces WHERE id = ?'),
    bySlug: db.prepare<[string], SpaceRow>('SELECT * FROM spaces WHERE slug = ?'),
    insert: db.prepare<[SpaceFields & { now: number }], SpaceRow>(
      `INSERT INTO spaces (title, slug, description, icon, visibility, position, created_at, updated_at)
       VALUES (@title, @slug, @description, @icon, @visibility,
               (SELECT IFNULL(MAX(position) + 1, 0) FROM spaces), @now, @now)
       RETURNING *`,
    ),
    update: db.prepare<[SpaceFields & { id: number; now: number }]>(
      `UPDATE spaces SET title = @title, slug = @slug, description = @description, icon = @icon,
         visibility = @visibility, updated_at = @now WHERE id = @id`,
    ),
    delete: db.prepare<[number]>('DELETE FROM spaces WHERE id = ?'),
    position: db.prepare<[number, number]>('UPDATE spaces SET position = ? WHERE id = ?'),
    counts: db.prepare<[], { space_id: number; n: number }>(
      'SELECT space_id, COUNT(*) AS n FROM pages GROUP BY space_id',
    ),
  };

  return {
    list: () => q.list.all().map(toSpace),
    findById: (id) => {
      const row = q.byId.get(id);
      return row && toSpace(row);
    },
    findBySlug: (slug) => {
      const row = q.bySlug.get(slug);
      return row && toSpace(row);
    },
    create(fields, now) {
      const row = q.insert.get({ ...fields, now });
      if (!row) throw new Error('Inserting a space returned no row');
      return toSpace(row);
    },
    update(id, fields, now) {
      q.update.run({ ...fields, id, now });
    },
    delete(id) {
      q.delete.run(id);
    },
    setPositions: db.transaction((orderedIds: readonly number[]) => {
      orderedIds.forEach((id, index) => q.position.run(index, id));
    }),
    pageCounts: () => new Map(q.counts.all().map((row) => [row.space_id, row.n])),
  };
}
