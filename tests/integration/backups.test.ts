/**
 * Backups end to end: making one (by hand and on schedule), what it holds,
 * downloading, and a full restore round trip, including the safety checks
 * on the way (password, owner only, unusable or newer backups, crafted
 * archives).
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../../src/db/connection.js';
import { latestSchemaVersion } from '../../src/db/migrate.js';
import { extractBackup, readBackupManifest } from '../../src/modules/backups/backup-archive.js';
import { applyPendingRestore, restorePending } from '../../src/modules/backups/restore.js';
import { writeTarGz } from '../../src/shared/tar.js';
import { DAY } from '../../src/shared/time.js';
import { createTestApp, createUser, type TestApp } from '../helpers/app.js';
import { TestClient } from '../helpers/client.js';

const PASSWORD = 'correct horse battery';

let t: TestApp;
let owner: TestClient;

beforeEach(async () => {
  t = await createTestApp();
  await createUser(t.db, { email: 'owner@example.com', password: PASSWORD, role: 'owner' });
  owner = new TestClient(t.app);
  await owner.login('owner@example.com', PASSWORD);
});
afterEach(async () => {
  await t.app.close();
});

const backupFiles = (): string[] =>
  existsSync(t.config.backupDir)
    ? readdirSync(t.config.backupDir).filter((f) => f.endsWith('.tar.gz'))
    : [];

async function addImage(): Promise<string> {
  const png = await sharp({
    create: { width: 40, height: 30, channels: 3, background: { r: 200, g: 50, b: 50 } },
  })
    .png()
    .toBuffer();
  await owner.get('/admin/media');
  const uploaded = await owner.upload('/admin/api/media', [{ name: 'red.png', data: png }], {
    csrf: 'header',
    accept: 'application/json',
  });
  return uploaded.json<{ media: { filename: string } }>().media.filename;
}

async function makeBackup(): Promise<string> {
  await owner.get('/admin/backups');
  const response = await owner.post('/admin/backups', {});
  expect(response.statusCode).toBe(303);
  const newest = backupFiles().sort().at(-1);
  if (!newest) throw new Error('no backup was made');
  return newest;
}

describe('making backups', () => {
  it('holds the database, images and a description', async () => {
    const image = await addImage();
    const filename = await makeBackup();
    expect(filename).toMatch(/^pagelet-20260115-120000-manual\.tar\.gz$/);

    const file = path.join(t.config.backupDir, filename);
    expect(await readBackupManifest(file)).toMatchObject({
      format: 1,
      app: 'pagelet',
      kind: 'manual',
      schema: latestSchemaVersion(),
    });
    const out = path.join(t.config.dataDir, 'check');
    await extractBackup(file, out, latestSchemaVersion());
    expect(existsSync(path.join(out, 'database.sqlite'))).toBe(true);
    expect(existsSync(path.join(out, 'media', image))).toBe(true);
    expect(readdirSync(path.join(out, 'media', 'thumbs'))).toHaveLength(1);

    const page = await owner.get('/admin/backups');
    expect(page.body).toContain('Backup created');
    expect(page.body).toContain(filename);
    expect(page.body).toContain('Last backup worked');
    // No leftovers next to the archive.
    expect(readdirSync(t.config.backupDir)).toEqual([filename]);
  });

  it('downloads a backup, and only for owners and admins', async () => {
    const filename = await makeBackup();
    const download = await owner.get(`/admin/backups/${filename}/download`);
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-disposition']).toBe(`attachment; filename="${filename}"`);
    expect(download.rawPayload.subarray(0, 2)).toEqual(Buffer.from([0x1f, 0x8b]));

    // Names that are not backups are refused before any file is looked at.
    expect((await owner.get('/admin/backups/pagelet.db/download')).statusCode).toBe(400);
    const missing = 'pagelet-20200101-000000-manual.tar.gz';
    expect((await owner.get(`/admin/backups/${missing}/download`)).statusCode).toBe(404);

    await createUser(t.db, { email: 'ed@example.com', password: PASSWORD, role: 'editor' });
    const editor = new TestClient(t.app);
    await editor.login('ed@example.com', PASSWORD);
    expect((await editor.get('/admin/backups')).statusCode).toBe(403);
    expect((await editor.get(`/admin/backups/${filename}/download`)).statusCode).toBe(403);
  });

  it('runs once a day on schedule and keeps the newest few', async () => {
    const run = () => t.app.backgroundJobs.find((job) => job.name === 'backups')?.run();
    await owner.get('/admin/backups');
    await owner.post('/admin/backups/schedule', { enabled: 'on', keep: '2' });

    await run();
    await run();
    expect(backupFiles()).toHaveLength(1);
    for (let day = 0; day < 3; day++) {
      t.clock.advance(DAY);
      await run();
    }
    const autos = backupFiles().filter((f) => f.endsWith('-auto.tar.gz'));
    expect(autos).toEqual([
      'pagelet-20260117-120000-auto.tar.gz',
      'pagelet-20260118-120000-auto.tar.gz',
    ]);

    await owner.post('/admin/backups/schedule', { keep: '2' });
    t.clock.advance(DAY);
    await run();
    expect(backupFiles()).toHaveLength(2);
  });

  it('shows a failed backup clearly, on the screen and the dashboard', async () => {
    // A file where the backups folder should be: nothing can be written.
    writeFileSync(t.config.backupDir, 'in the way');
    await owner.get('/admin/backups');
    const response = await owner.post('/admin/backups', {});
    expect(response.statusCode).toBe(400);
    expect(response.body).toContain('The backup couldn&#39;t be made');
    expect((await owner.get('/admin/backups')).body).toContain('The last backup failed');
    expect((await owner.get('/admin')).body).toContain('data-notice="backups"');
  });
});

describe('restoring', () => {
  it('needs the owner password, then restores everything on restart', async () => {
    const image = await addImage();
    const filename = await makeBackup();

    // Changes made after the backup.
    await owner.get('/admin/settings');
    await owner.post('/admin/settings/general', {
      name: 'Changed later',
      description: '',
      language: 'en',
      timeZone: 'UTC',
    });

    const confirm = await owner.get(`/admin/backups/${filename}/restore`);
    expect(confirm.statusCode).toBe(200);
    expect(confirm.body).toContain('Everything on the site will go back');

    const wrong = await owner.post(`/admin/backups/${filename}/restore`, { password: 'nope' });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.body).toContain('That password isn&#39;t right.');
    expect(restorePending(t.config.dataDir)).toBe(false);

    const accepted = await owner.post(`/admin/backups/${filename}/restore`, { password: PASSWORD });
    expect(accepted.statusCode).toBe(200);
    expect(accepted.body).toContain('data-wait-restart');
    expect(restorePending(t.config.dataDir)).toBe(true);
    // A safety backup of the site as it was.
    expect(backupFiles().some((f) => f.endsWith('-pre-restore.tar.gz'))).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(t.restarts.count).toBe(1);

    // What the next start does. (The test app's own database is in memory.)
    writeFileSync(path.join(t.config.mediaDir, image), 'overwritten');
    const result = await applyPendingRestore({
      dataDir: t.config.dataDir,
      backupDir: t.config.backupDir,
      maxSchema: latestSchemaVersion(),
      now: Date.now(),
    });
    expect(result).toMatchObject({ ok: true, filename });
    expect(restorePending(t.config.dataDir)).toBe(false);
    const restored = openDatabase(path.join(t.config.dataDir, 'pagelet.db'));
    const name = restored.prepare("SELECT value FROM settings WHERE key = 'site.name'").get() as
      { value: string } | undefined;
    restored.close();
    expect(name?.value ?? '"pagelet"').not.toContain('Changed later');
    expect(readFileSync(path.join(t.config.mediaDir, image)).subarray(1, 4).toString()).toBe('PNG');
    expect((await owner.get('/admin/backups')).body).toContain('The site was restored from');
  });

  it('is for owners only', async () => {
    const filename = await makeBackup();
    await createUser(t.db, { email: 'admin@example.com', password: PASSWORD, role: 'admin' });
    const admin = new TestClient(t.app);
    await admin.login('admin@example.com', PASSWORD);
    const list = await admin.get('/admin/backups');
    expect(list.statusCode).toBe(200);
    expect(list.body).not.toContain('/restore"');
    expect((await admin.get(`/admin/backups/${filename}/restore`)).statusCode).toBe(403);
    expect(
      (await admin.post(`/admin/backups/${filename}/restore`, { password: PASSWORD })).statusCode,
    ).toBe(403);
  });

  it('refuses files that are not usable backups', async () => {
    await owner.get('/admin/backups');
    const { mkdirSync } = await import('node:fs');
    mkdirSync(t.config.backupDir, { recursive: true });
    const fake = 'pagelet-20260101-000000-manual.tar.gz';
    writeFileSync(path.join(t.config.backupDir, fake), 'not a backup');
    const page = await owner.get(`/admin/backups/${fake}/restore`);
    expect(page.statusCode).toBe(400);
    expect(page.body).toContain('This backup can&#39;t be used');
    const post = await owner.post(`/admin/backups/${fake}/restore`, { password: PASSWORD });
    expect(post.statusCode).toBe(400);
    expect(restorePending(t.config.dataDir)).toBe(false);
  });

  it('accepts a backup made before the project was renamed (docsite)', async () => {
    const { mkdirSync } = await import('node:fs');
    const dir = t.config.backupDir;
    mkdirSync(dir, { recursive: true });
    const manifest = path.join(t.config.dataDir, 'legacy.json');
    const schema = (
      t.db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get() as { v: number }
    ).v;
    writeFileSync(
      manifest,
      JSON.stringify({
        format: 1,
        app: 'docsite',
        version: '0.1.0-rc.6',
        schema,
        kind: 'manual',
        createdAt: 0,
      }),
    );
    const dbCopy = path.join(t.config.dataDir, 'legacy-db.sqlite');
    await t.db.backup(dbCopy);
    const legacy = 'docsite-20261208-120000-manual.tar.gz';
    await writeTarGz(path.join(dir, legacy), [
      { name: 'backup.json', file: manifest },
      { name: 'database.sqlite', file: dbCopy },
    ]);

    const list = await owner.get('/admin/backups');
    expect(list.body).toContain(legacy);
    expect((await owner.get(`/admin/backups/${legacy}/restore`)).statusCode).toBe(200);
    const restore = await owner.post(`/admin/backups/${legacy}/restore`, { password: PASSWORD });
    expect(restore.statusCode).toBe(200);
    expect(restore.body).toContain('data-wait-restart');
    expect(restorePending(t.config.dataDir)).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 700));
    // What the next start does: unpack it in place of the current data.
    const result = await applyPendingRestore({
      dataDir: t.config.dataDir,
      backupDir: t.config.backupDir,
      maxSchema: latestSchemaVersion(),
      now: Date.now(),
    });
    expect(result).toMatchObject({ ok: true, filename: legacy });
  });
  it('refuses a backup from a newer version, and crafted archives', async () => {
    const { mkdirSync } = await import('node:fs');
    const dir = t.config.backupDir;
    mkdirSync(dir, { recursive: true });
    const manifest = (schema: number) => {
      const file = path.join(t.config.dataDir, `m-${String(schema)}.json`);
      writeFileSync(
        file,
        JSON.stringify({
          format: 1,
          app: 'pagelet',
          version: '9.0.0',
          schema,
          kind: 'manual',
          createdAt: 0,
        }),
      );
      return file;
    };
    const dbCopy = path.join(t.config.dataDir, 'db-copy.sqlite');
    await t.db.backup(dbCopy);

    const newer = 'pagelet-20260101-000000-manual.tar.gz';
    await writeTarGz(path.join(dir, newer), [
      { name: 'backup.json', file: manifest(999) },
      { name: 'database.sqlite', file: dbCopy },
    ]);
    await owner.get('/admin/backups');
    const tooNew = await owner.post(`/admin/backups/${newer}/restore`, { password: PASSWORD });
    expect(tooNew.statusCode).toBe(400);
    expect(tooNew.body).toContain('made by a newer version of PageLet (9.0.0)');

    const crafted = 'pagelet-20260102-000000-manual.tar.gz';
    const evil = path.join(t.config.dataDir, 'evil.txt');
    writeFileSync(evil, 'escape');
    await writeTarGz(path.join(dir, crafted), [
      { name: 'backup.json', file: manifest(1) },
      { name: 'database.sqlite', file: dbCopy },
      { name: '../../escaped.txt', file: evil },
    ]);
    const out = path.join(t.config.dataDir, 'staging-test');
    await expect(
      extractBackup(path.join(dir, crafted), out, latestSchemaVersion()),
    ).rejects.toThrow(/unexpected file: \.\.\/\.\.\/escaped\.txt/);
    expect(existsSync(path.join(t.config.dataDir, '..', 'escaped.txt'))).toBe(false);

    // Applied at startup, a bad backup leaves the site as it was.
    const { writeRestoreMarker } = await import('../../src/modules/backups/restore.js');
    await writeRestoreMarker(t.config.dataDir, crafted);
    const result = await applyPendingRestore({
      dataDir: t.config.dataDir,
      backupDir: dir,
      maxSchema: latestSchemaVersion(),
      now: 0,
    });
    expect(result).toMatchObject({ ok: false });
    expect(result?.error).toContain('unexpected file');
    expect(existsSync(path.join(t.config.dataDir, '.restore-staging'))).toBe(false);
  });
});
