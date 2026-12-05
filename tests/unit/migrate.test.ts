import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openDatabase } from '../../src/db/connection.js';
import {
  appliedVersion,
  loadMigrations,
  migrate,
  MigrationError,
  type Migration,
} from '../../src/db/migrate.js';
import { snapshotDatabase } from '../../src/modules/backups/database-snapshot.js';
import { MIGRATIONS_DIR } from '../../src/shared/paths.js';

const tempDirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'docsite-test-'));
  tempDirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const m = (version: number, sql: string): Migration => ({ version, name: `m${version}`, sql });

describe('loadMigrations', () => {
  it('loads the real migrations in order', () => {
    const migrations = loadMigrations(MIGRATIONS_DIR);
    expect(migrations[0]?.version).toBe(1);
    expect(migrations.map((x) => x.version)).toEqual(migrations.map((_, i) => i + 1));
  });

  it('rejects badly named files and gaps', () => {
    const bad = tempDir();
    writeFileSync(path.join(bad, 'init.sql'), '');
    expect(() => loadMigrations(bad)).toThrow(MigrationError);

    const gap = tempDir();
    writeFileSync(path.join(gap, '0001_a.sql'), '');
    writeFileSync(path.join(gap, '0003_c.sql'), '');
    expect(() => loadMigrations(gap)).toThrow(/without gaps/);
  });
});

describe('migrate', () => {
  it('applies every migration to an empty database, then nothing on the next run', async () => {
    const db = openDatabase(':memory:');
    const migrations = loadMigrations(MIGRATIONS_DIR);
    const first = await migrate(db, migrations);
    expect(first.applied).toHaveLength(migrations.length);
    expect((await migrate(db, migrations)).applied).toEqual([]);
    expect(appliedVersion(db)).toBe(migrations.length);
  });

  it('upgrades a database from an older version and backs it up first', async () => {
    const db = openDatabase(':memory:');
    await migrate(db, [m(1, 'CREATE TABLE a (x INTEGER) STRICT; INSERT INTO a VALUES (1);')]);

    const beforeMigrate = vi.fn(() => Promise.resolve());
    const result = await migrate(
      db,
      [m(1, 'unused'), m(2, 'ALTER TABLE a ADD COLUMN y INTEGER;')],
      { beforeMigrate },
    );
    expect(result.applied).toEqual([2]);
    expect(beforeMigrate).toHaveBeenCalledOnce();
    expect(db.prepare('SELECT x, y FROM a').get()).toEqual({ x: 1, y: null });
  });

  it('does not back up a brand-new database', async () => {
    const beforeMigrate = vi.fn(() => Promise.resolve());
    await migrate(openDatabase(':memory:'), [m(1, 'CREATE TABLE a (x INTEGER);')], {
      beforeMigrate,
    });
    expect(beforeMigrate).not.toHaveBeenCalled();
  });

  it('rolls back a failing migration completely', async () => {
    const db = openDatabase(':memory:');
    await expect(
      migrate(db, [m(1, 'CREATE TABLE a (x INTEGER); THIS IS NOT SQL;')]),
    ).rejects.toThrow(MigrationError);
    expect(appliedVersion(db)).toBe(0);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'a'").get()).toBeUndefined();
  });

  it('refuses a database made by a newer version', async () => {
    const db = openDatabase(':memory:');
    await migrate(db, [m(1, 'SELECT 1;'), m(2, 'SELECT 1;')]);
    await expect(migrate(db, [m(1, 'SELECT 1;')])).rejects.toThrow(/newer version/);
  });

  it('pre-migration snapshot is a readable copy of the database', async () => {
    const dir = tempDir();
    const db = openDatabase(path.join(dir, 'live.db'));
    db.exec('CREATE TABLE a (x INTEGER); INSERT INTO a VALUES (42);');

    const file = await snapshotDatabase(db, path.join(dir, 'backups'), 'pre-migration', 0);
    expect(path.basename(file)).toBe('pre-migration-19700101-000000.sqlite');
    expect(readdirSync(path.join(dir, 'backups'))).toHaveLength(1);

    const copy = openDatabase(file);
    expect(copy.prepare('SELECT x FROM a').get()).toEqual({ x: 42 });
    copy.close();
    db.close();
  });
});
