/**
 * The System screen and the update check: who may see it, what it shows,
 * and how a new release reaches the dashboard.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PROJECT_REPO } from '../../src/shared/project.js';
import { APP_VERSION } from '../../src/shared/paths.js';
import { DAY, MINUTE } from '../../src/shared/time.js';
import { createTestApp, createUser, type TestApp } from '../helpers/app.js';
import { TestClient } from '../helpers/client.js';

const PASSWORD = 'correct horse battery';
const LATEST = `https://api.github.com/repos/${PROJECT_REPO}/releases/latest`;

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

const release = (tag: string) => ({
  status: 200,
  body: JSON.stringify({
    tag_name: tag,
    body: 'Faster search <script>alert(1)</script>',
    html_url: `https://github.com/${PROJECT_REPO}/releases/tag/${tag}`,
  }),
});

async function checkNow(): Promise<string> {
  await owner.get('/admin/system');
  const response = await owner.post('/admin/system/check-updates', {});
  expect(response.statusCode).toBe(303);
  return (await owner.get('/admin/system')).body;
}

describe('system screen', () => {
  it('shows the version, health and sizes to the owner only', async () => {
    const page = await owner.get('/admin/system');
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain(`This site runs PageLet ${APP_VERSION}.`);
    expect(page.body).toContain('Everything is working.');
    expect(page.body).toContain('Memory in use');
    expect(page.body).toContain('href="/admin/system"');

    await createUser(t.db, { email: 'admin@example.com', password: PASSWORD, role: 'admin' });
    const admin = new TestClient(t.app);
    await admin.login('admin@example.com', PASSWORD);
    expect((await admin.get('/admin/system')).statusCode).toBe(403);
    expect((await admin.get('/admin')).body).not.toContain('href="/admin/system"');
  });

  it('checks for updates and shows a newer release, safely', async () => {
    t.web.set(LATEST, release('v9.9.9'));
    const page = await checkNow();
    expect(t.webRequests).toEqual([LATEST]);
    expect(page).toContain('Checked for updates');
    expect(page).toContain('Version 9.9.9 is available.');
    expect(page).toContain('sudo pagelet update');
    expect(page).toContain('Faster search');
    expect(page).not.toContain('<script>alert(1)');
    expect((await owner.get('/admin')).body).toContain('PageLet 9.9.9 is available.');
  });

  it('says so when up to date, when nothing is released and when GitHub fails', async () => {
    t.web.set(LATEST, release(`v${APP_VERSION}`));
    expect(await checkNow()).toContain('You have the newest version.');

    t.web.set(LATEST, { status: 404, body: '{}' });
    expect(await checkNow()).toContain('No releases have been published yet.');

    t.web.delete(LATEST);
    const failed = await checkNow();
    expect(failed).toContain('Couldn&#39;t check for updates');
    expect((await owner.get('/admin')).body).not.toContain('data-notice="update"');
  });

  it('checks once a day when on, never when off', async () => {
    t.web.set(LATEST, release('v9.9.9'));
    const run = () => t.app.backgroundJobs.find((job) => job.name === 'update-check')?.run();
    await run();
    await run();
    expect(t.webRequests).toHaveLength(1);
    t.clock.advance(DAY);
    await run();
    expect(t.webRequests).toHaveLength(2);

    await owner.get('/admin/system');
    await owner.post('/admin/system/update-check', {});
    t.clock.advance(DAY);
    await run();
    expect(t.webRequests).toHaveLength(2);
    expect((await owner.get('/admin/system')).body).not.toMatch(/name="enabled"[^>]*checked/);
  });
});

describe('"Update now"', () => {
  const data = (name: string) => path.join(t.config.dataDir, name);
  const helperInstalled = () => {
    writeFileSync(data('updater.json'), '{"ready":true}');
  };
  /** What the server's helper writes as it goes. */
  const serverReports = (fields: Record<string, unknown>) => {
    writeFileSync(
      data('update-status.json'),
      JSON.stringify({ from: APP_VERSION, to: '', message: '', at: t.clock(), ...fields }),
    );
  };
  const updateNow = async (password = PASSWORD) => {
    await owner.get('/admin/system');
    return owner.post('/admin/system/update', { password });
  };
  const progress = async () =>
    (await owner.get('/admin/api/system/update-status', { accept: 'application/json' })).json<{
      busy: boolean;
      ok: boolean;
      text: string;
    }>();

  beforeEach(() => {
    t.web.set(LATEST, release('v9.9.9'));
  });

  it('shows the command, not the button, until the server has the helper', async () => {
    const page = await checkNow();
    expect(page).toContain('sudo pagelet update');
    expect(page).toContain('Update now&quot; button appears here');
    expect(page).not.toContain('action="/admin/system/update"');

    const response = await updateNow();
    expect(response.statusCode).toBe(400);
    expect(response.body).toContain('no update to install from here');
    expect(existsSync(data('update-request'))).toBe(false);
  });

  it('asks for the password, then asks the server to update', async () => {
    helperInstalled();
    expect(await checkNow()).toContain('Update to 9.9.9 now');

    const wrong = await updateNow('not my password');
    expect(wrong.statusCode).toBe(400);
    expect(wrong.body).toContain('That password isn&#39;t right.');
    expect(existsSync(data('update-request'))).toBe(false);

    const right = await updateNow();
    expect(right.statusCode).toBe(303);
    expect(readFileSync(data('update-request'), 'utf8')).toBe('');
    const page = (await owner.get('/admin/system')).body;
    expect(page).toContain('Asking the server to update…');
    expect(page).toContain('data-update-progress');
    expect(page).not.toContain('action="/admin/system/update"');
    expect(await progress()).toEqual({
      busy: true,
      ok: true,
      text: 'Asking the server to update…',
    });

    // Only one at a time.
    const again = await updateNow();
    expect(again.statusCode).toBe(400);
    expect(again.body).toContain('An update is already running.');
  });

  it('follows the server through to the end', async () => {
    helperInstalled();
    await checkNow();
    expect((await updateNow()).statusCode).toBe(303);

    serverReports({ state: 'running', step: 'restarting', to: '9.9.9' });
    expect(await progress()).toEqual({ busy: true, ok: true, text: 'Starting the new version…' });

    serverReports({ state: 'done', step: 'updated', to: '9.9.9' });
    expect(await progress()).toEqual({ busy: false, ok: true, text: 'Updated to PageLet 9.9.9.' });
    const updated = (await owner.get('/admin/system')).body;
    expect(updated).toContain('Updated to PageLet 9.9.9.');
    expect(updated).not.toContain('You have the newest version.');

    serverReports({ state: 'failed', step: 'rolled-back', to: '9.9.9' });
    expect((await progress()).text).toBe(
      `PageLet 9.9.9 didn't start, so the site went back to ${APP_VERSION} with its data as it was. Nothing was lost.`,
    );
    serverReports({ state: 'failed', step: 'failed', message: "Couldn't download <pagelet>." });
    expect((await owner.get('/admin/system')).body).toContain(
      'The update didn&#39;t work: Couldn&#39;t download &lt;pagelet&gt;.',
    );

    // A day later the result is no longer shown.
    t.clock.advance(DAY + 1);
    expect(await progress()).toEqual({ busy: false, ok: true, text: '' });
  });

  it("says so when the server doesn't pick the request up", async () => {
    helperInstalled();
    await checkNow();
    expect((await updateNow()).statusCode).toBe(303);
    t.clock.advance(3 * MINUTE);
    const stuck = await progress();
    expect(stuck.busy).toBe(false);
    expect(stuck.text).toContain("The server didn't start the update.");
    expect((await updateNow()).statusCode).toBe(303);
  });

  it('ignores a damaged status file', async () => {
    helperInstalled();
    writeFileSync(data('update-status.json'), '{"state":"running"');
    expect(await progress()).toEqual({ busy: false, ok: true, text: '' });
    await checkNow();
    expect((await updateNow()).statusCode).toBe(303);
  });

  it('is for the owner only', async () => {
    helperInstalled();
    await checkNow();
    await createUser(t.db, { email: 'admin@example.com', password: PASSWORD, role: 'admin' });
    const admin = new TestClient(t.app);
    await admin.login('admin@example.com', PASSWORD);
    await admin.get('/admin');
    expect((await admin.post('/admin/system/update', { password: PASSWORD })).statusCode).toBe(403);
    expect((await admin.get('/admin/api/system/update-status')).statusCode).toBe(403);
    expect(existsSync(data('update-request'))).toBe(false);
  });
});
