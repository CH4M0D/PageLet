/**
 * The System screen and the update check: who may see it, what it shows,
 * and how a new release reaches the dashboard.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PROJECT_REPO } from '../../src/shared/project.js';
import { APP_VERSION } from '../../src/shared/paths.js';
import { DAY } from '../../src/shared/time.js';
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
    expect(page.body).toContain(`This site runs docsite ${APP_VERSION}.`);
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
    expect(page).toContain('sudo docsite update');
    expect(page).toContain('Faster search');
    expect(page).not.toContain('<script>alert(1)');
    expect((await owner.get('/admin')).body).toContain('docsite 9.9.9 is available.');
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
