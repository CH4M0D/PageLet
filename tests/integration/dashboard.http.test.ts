/**
 * The dashboard's "Getting started" list: each person can close it, and
 * bring it back, without affecting anyone else.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, createUser, type TestApp } from '../helpers/app.js';
import { TestClient } from '../helpers/client.js';

const PASSWORD = 'correct horse battery';
let t: TestApp;
let owner: TestClient;
let admin: TestClient;

beforeEach(async () => {
  t = await createTestApp();
  await createUser(t.db, { email: 'owner@example.com', password: PASSWORD, role: 'owner' });
  await createUser(t.db, { email: 'admin@example.com', password: PASSWORD, role: 'admin' });
  owner = new TestClient(t.app);
  admin = new TestClient(t.app);
  await owner.login('owner@example.com', PASSWORD);
  await admin.login('admin@example.com', PASSWORD);
});
afterEach(async () => {
  await t.app.close();
});

const shown = (html: string) => html.includes('id="checklist-title"');

describe('getting started', () => {
  it('can be closed with the ×, by each person for themselves', async () => {
    const before = (await owner.get('/admin')).body;
    expect(shown(before)).toBe(true);
    expect(before).toContain('aria-label="Hide getting started"');

    const closed = await owner.post('/admin/checklist', { hidden: '1' });
    expect(closed.statusCode).toBe(303);
    const after = (await owner.get('/admin')).body;
    expect(after).toContain('Getting started is hidden.');
    expect(shown(after)).toBe(false);
    expect(after).toMatch(/Show getting started \(\d of \d done\)/);

    // Still there for the admin.
    expect(shown((await admin.get('/admin')).body)).toBe(true);
  });

  it('comes back when asked', async () => {
    await owner.get('/admin');
    await owner.post('/admin/checklist', { hidden: '1' });
    await owner.get('/admin');
    expect((await owner.post('/admin/checklist', { hidden: '0' })).statusCode).toBe(303);
    const page = (await owner.get('/admin')).body;
    expect(shown(page)).toBe(true);
    expect(page).not.toContain('Show getting started');
  });

  it('needs the form token', async () => {
    const response = await t.app.inject({ method: 'POST', url: '/admin/checklist' });
    expect([303, 401, 403]).toContain(response.statusCode);
    expect(shown((await owner.get('/admin')).body)).toBe(true);
  });
});
