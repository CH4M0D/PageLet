/**
 * Spaces and pages through HTTP: the admin screens, the JSON move API and
 * the public site, as a browser would use them.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Role } from '../../src/shared/types.js';
import { createTestApp, createUser, type TestApp } from '../helpers/app.js';
import { TestClient } from '../helpers/client.js';

const PASSWORD = 'correct horse battery';

let t: TestApp;

beforeEach(async () => {
  t = await createTestApp();
});
afterEach(async () => {
  await t.app.close();
});

async function signedIn(role: Role = 'owner'): Promise<TestClient> {
  await createUser(t.db, { email: `${role}@example.com`, password: PASSWORD, role });
  const browser = new TestClient(t.app);
  await browser.login(`${role}@example.com`, PASSWORD);
  return browser;
}

const spaceForm = { title: 'Guides', slug: '', description: '', icon: '', visibility: 'public' };

async function createSpace(browser: TestClient, form = spaceForm): Promise<number> {
  await browser.get('/admin/spaces/new');
  const response = await browser.post('/admin/spaces', form);
  expect(response.statusCode).toBe(303);
  return Number(/\/admin\/spaces\/(\d+)\/pages/.exec(response.headers.location ?? '')?.[1]);
}

async function createPage(
  browser: TestClient,
  spaceId: number,
  title: string,
  parentId = '',
): Promise<number> {
  await browser.get(`/admin/spaces/${spaceId}/pages`);
  const response = await browser.post(`/admin/spaces/${spaceId}/pages`, { title, parentId });
  expect(response.statusCode).toBe(303);
  return Number(/\/admin\/pages\/(\d+)/.exec(response.headers.location ?? '')?.[1]);
}

async function publish(browser: TestClient, pageId: number): Promise<void> {
  await browser.get(`/admin/pages/${pageId}`);
  expect((await browser.post(`/admin/pages/${pageId}/publish`)).statusCode).toBe(303);
}

describe('admin: spaces', () => {
  it('needs a signed-in user', async () => {
    const response = await new TestClient(t.app).get('/admin/spaces');
    expect(response.statusCode).toBe(303);
    expect(response.headers.location).toBe('/admin/login?next=%2Fadmin%2Fspaces');
  });

  it('links the logo and site name in the admin bar to the public site', async () => {
    const browser = await signedIn();
    const dashboard = await browser.get('/admin');
    expect(dashboard.body).toMatch(/<a class="admin-bar__brand" href="\/">/);
  });

  it('creates a space and lists it', async () => {
    const browser = await signedIn();
    await createSpace(browser);
    const list = await browser.get('/admin/spaces');
    expect(list.body).toContain('Guides');
    expect(list.body).toContain('/guides');
  });

  it('explains a reserved web address next to the field', async () => {
    const browser = await signedIn();
    await browser.get('/admin/spaces/new');
    const response = await browser.post('/admin/spaces', { ...spaceForm, slug: 'admin' });
    expect(response.statusCode).toBe(400);
    expect(response.body).toContain('used by the site itself');
    expect(response.body).toContain('value="Guides"');
  });

  it("doesn't let editors delete spaces", async () => {
    const owner = await signedIn('owner');
    const spaceId = await createSpace(owner);
    const editor = await signedIn('editor');
    const form = await editor.get(`/admin/spaces/${spaceId}`);
    expect(form.body).not.toContain('Delete this space');
    await editor.get(`/admin/spaces/${spaceId}/delete`);
    expect((await editor.post(`/admin/spaces/${spaceId}/delete`)).statusCode).toBe(403);
  });

  it('deletes a space after confirmation', async () => {
    const browser = await signedIn();
    const spaceId = await createSpace(browser);
    const confirm = await browser.get(`/admin/spaces/${spaceId}/delete`);
    expect(confirm.body).toContain('Delete Guides?');
    expect((await browser.post(`/admin/spaces/${spaceId}/delete`)).statusCode).toBe(303);
    expect((await browser.get(`/admin/spaces/${spaceId}`)).statusCode).toBe(404);
  });
});

describe('admin: pages', () => {
  it('creates, publishes and shows a page on the public site', async () => {
    const browser = await signedIn();
    const spaceId = await createSpace(browser);
    const pageId = await createPage(browser, spaceId, 'Getting started');
    const anonymous = new TestClient(t.app);
    expect((await anonymous.get('/guides/getting-started')).statusCode).toBe(404);

    await publish(browser, pageId);
    const page = await anonymous.get('/guides/getting-started');
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('<h1>Getting started</h1>');
    // Public pages set no cookies, so they can be cached.
    expect(page.headers['set-cookie']).toBeUndefined();
  });

  it('moves pages with the no-JavaScript buttons', async () => {
    const browser = await signedIn();
    const spaceId = await createSpace(browser);
    await createPage(browser, spaceId, 'First');
    const second = await createPage(browser, spaceId, 'Second');
    await browser.get(`/admin/spaces/${spaceId}/pages`);
    await browser.post(`/admin/pages/${second}/nudge`, { direction: 'up' });
    const tree = (await browser.get(`/admin/spaces/${spaceId}/pages`)).body;
    expect(tree.indexOf('>Second<')).toBeLessThan(tree.indexOf('>First<'));
  });

  it('moves pages through the JSON API, which needs the CSRF header', async () => {
    const browser = await signedIn();
    const spaceId = await createSpace(browser);
    const parent = await createPage(browser, spaceId, 'Parent');
    const child = await createPage(browser, spaceId, 'Child');
    await browser.get(`/admin/spaces/${spaceId}/pages`);

    const move = { id: child, parentId: parent, position: 0 };
    expect((await browser.postJson('/admin/api/pages/move', move, { csrf: null })).statusCode).toBe(
      403,
    );
    const response = await browser.postJson('/admin/api/pages/move', move);
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });

    const bad = await browser.postJson('/admin/api/pages/move', {
      id: parent,
      parentId: child,
      position: 0,
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toMatchObject({ error: { code: 'BAD_REQUEST' } });
  });

  it('redirects the old address after a rename', async () => {
    const browser = await signedIn();
    const spaceId = await createSpace(browser);
    const pageId = await createPage(browser, spaceId, 'Install');
    await publish(browser, pageId);
    await browser.get(`/admin/pages/${pageId}`);
    await browser.post(`/admin/pages/${pageId}`, {
      title: 'Install',
      slug: 'installation',
      description: '',
    });

    const old = await new TestClient(t.app).get('/guides/install');
    expect(old.statusCode).toBe(301);
    expect(old.headers.location).toBe('/guides/installation');
  });

  it('escapes page titles everywhere', async () => {
    const browser = await signedIn();
    const spaceId = await createSpace(browser);
    const pageId = await createPage(browser, spaceId, '<script>alert(1)</script>');
    await publish(browser, pageId);
    const admin = await browser.get(`/admin/spaces/${spaceId}/pages`);
    const site = await new TestClient(t.app).get('/guides/script-alert-1-script');
    for (const body of [admin.body, site.body]) {
      expect(body).not.toContain('<script>alert(1)</script>');
      expect(body).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    }
  });
});

describe('public site', () => {
  it('shows private spaces to signed-in users only, and never caches them', async () => {
    const browser = await signedIn();
    const spaceId = await createSpace(browser, {
      ...spaceForm,
      title: 'Team',
      visibility: 'private',
    });
    await publish(browser, await createPage(browser, spaceId, 'Notes'));

    const anonymous = new TestClient(t.app);
    expect((await anonymous.get('/team')).statusCode).toBe(404);
    expect((await anonymous.get('/team/notes')).statusCode).toBe(404);
    expect((await anonymous.get('/')).body).not.toContain('Team');

    const page = await browser.get('/team/notes');
    expect(page.statusCode).toBe(200);
    expect(page.headers['cache-control']).toBe('private, no-store');
  });

  it('answers unknown addresses with a friendly 404', async () => {
    const response = await new TestClient(t.app).get('/nothing/here');
    expect(response.statusCode).toBe(404);
    expect(response.body).toContain('Page not found');
  });
});
