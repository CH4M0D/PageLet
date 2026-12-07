/**
 * Phase 7a over HTTP: scheduling, history and restore, the draft preview,
 * and Markdown export and import.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { HOUR } from '../../src/shared/time.js';
import { createTestApp, createUser, type TestApp } from '../helpers/app.js';
import { TestClient } from '../helpers/client.js';

const PASSWORD = 'correct horse battery';

let t: TestApp;
let browser: TestClient;
let pageId: number;

const doc = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

const saveDraft = (title: string, text: string) =>
  browser.postJson(
    `/admin/api/pages/${pageId}/draft`,
    { title, description: '', doc: doc(text) },
    { method: 'PUT' },
  );

beforeEach(async () => {
  t = await createTestApp();
  await createUser(t.db, { email: 'ed@example.com', password: PASSWORD, role: 'editor' });
  browser = new TestClient(t.app);
  await browser.login('ed@example.com', PASSWORD);
  await browser.get('/admin/spaces/new');
  await browser.post('/admin/spaces', {
    title: 'Guides',
    slug: '',
    description: '',
    icon: '',
    visibility: 'public',
  });
  await browser.get('/admin/spaces/1/pages');
  const created = await browser.post('/admin/spaces/1/pages', { title: 'Intro', parentId: '' });
  pageId = Number(/(\d+)/.exec(created.headers.location ?? '')?.[1]);
  await browser.get(`/admin/pages/${pageId}/edit`);
});
afterEach(async () => {
  await t.app.close();
});

describe('scheduling', () => {
  it('schedules a draft, which goes live by itself', async () => {
    await saveDraft('Intro', 'Coming soon');
    const at = t.clock() + HOUR;
    const response = await browser.postJson(`/admin/api/pages/${pageId}/schedule`, { at });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ state: 'scheduled', publishAt: at });

    const reader = new TestClient(t.app);
    expect((await reader.get('/guides/intro')).statusCode).toBe(404);
    t.clock.advance(HOUR);
    const live = await reader.get('/guides/intro');
    expect(live.statusCode).toBe(200);
    expect(live.body).toContain('Coming soon');
  });

  it('refuses a live page with a 400 (a 409 would freeze the editor)', async () => {
    await browser.postJson(`/admin/api/pages/${pageId}/publish`, {});
    const response = await browser.postJson(`/admin/api/pages/${pageId}/schedule`, {
      at: t.clock() + HOUR,
    });
    expect(response.statusCode).toBe(400);
    expect(response.json<{ error: { message: string } }>().error.message).toContain('already live');
  });

  it('needs the CSRF token and a valid time', async () => {
    const noToken = await browser.postJson(
      `/admin/api/pages/${pageId}/schedule`,
      { at: t.clock() + HOUR },
      { csrf: null },
    );
    expect(noToken.statusCode).toBe(403);
    const bad = await browser.postJson(`/admin/api/pages/${pageId}/schedule`, { at: 'tomorrow' });
    expect(bad.statusCode).toBe(400);
  });

  it('shows the time on the page settings screen', async () => {
    await browser.postJson(`/admin/api/pages/${pageId}/schedule`, { at: t.clock() + HOUR });
    const settings = await browser.get(`/admin/pages/${pageId}`);
    expect(settings.body).toContain('Goes live on');
    expect(settings.body).toContain('data-local-time');
    expect(settings.body).toContain('Cancel schedule');
  });
});

describe('history', () => {
  it('lists versions, shows one, and restores it into the draft', async () => {
    await saveDraft('Intro', 'First version');
    await browser.postJson(`/admin/api/pages/${pageId}/publish`, {});
    t.clock.advance(1000);
    await saveDraft('Intro v2', 'Second version');
    await browser.postJson(`/admin/api/pages/${pageId}/publish`, {});

    const list = await browser.get(`/admin/pages/${pageId}/history`);
    expect(list.statusCode).toBe(200);
    const ids = [...list.body.matchAll(/\/history\/(\d+)"/g)].map((m) => Number(m[1]));
    expect(ids).toHaveLength(2);
    expect(list.body.indexOf('Intro v2')).toBeLessThan(list.body.lastIndexOf('>Intro<'));
    expect(list.body).toContain('Live');

    const oldest = ids[1] ?? 0;
    const view = await browser.get(`/admin/pages/${pageId}/history/${oldest}`);
    expect(view.body).toContain('<p>First version</p>');

    const restore = await browser.post(`/admin/pages/${pageId}/history/${oldest}/restore`, {});
    expect(restore.statusCode).toBe(303);
    expect(restore.headers.location).toBe(`/admin/pages/${pageId}/edit`);
    const editor = await browser.get(`/admin/pages/${pageId}/edit`);
    expect(editor.body).toContain('First version');
    expect(editor.body).toContain('Version restored to the draft');
    // Readers still see the published version.
    expect((await new TestClient(t.app).get('/guides/intro')).body).toContain('Second version');
  });

  it('needs the CSRF token to restore, and 404s for another page', async () => {
    await browser.postJson(`/admin/api/pages/${pageId}/publish`, {});
    const list = await browser.get(`/admin/pages/${pageId}/history`);
    const id = Number(/\/history\/(\d+)"/.exec(list.body)?.[1]);
    const noToken = await browser.post(
      `/admin/pages/${pageId}/history/${id}/restore`,
      {},
      {
        csrf: null,
      },
    );
    expect(noToken.statusCode).toBe(403);
    await browser.get('/admin/spaces/1/pages');
    const other = await browser.post('/admin/spaces/1/pages', { title: 'Other', parentId: '' });
    const otherId = Number(/(\d+)/.exec(other.headers.location ?? '')?.[1]);
    expect((await browser.get(`/admin/pages/${otherId}/history/${id}`)).statusCode).toBe(404);
  });
});

describe('preview', () => {
  it('shows the saved draft in the public layout, marked and not indexed', async () => {
    await saveDraft('Intro', 'Draft only words');
    const preview = await browser.get(`/admin/pages/${pageId}/preview`);
    expect(preview.statusCode).toBe(200);
    expect(preview.body).toContain('class="preview-banner"');
    expect(preview.body).toContain('Draft only words');
    expect(preview.body).toContain('<meta name="robots" content="noindex">');
    expect(preview.body).not.toContain('rel="canonical"');
    expect(preview.headers['cache-control']).toBe('no-store');
  });

  it('is for signed-in users only', async () => {
    const reader = new TestClient(t.app);
    const response = await reader.get(`/admin/pages/${pageId}/preview`);
    expect(response.statusCode).toBe(303);
    expect(response.headers.location).toMatch(/^\/admin\/login/);
  });
});

describe('Markdown', () => {
  it('exports the draft as a .md download', async () => {
    await saveDraft('Intro', 'Hello *world*');
    const response = await browser.get(`/admin/pages/${pageId}/export.md`);
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('text/markdown; charset=utf-8');
    expect(response.headers['content-disposition']).toBe('attachment; filename="intro.md"');
    expect(response.body).toBe('---\ntitle: "Intro"\n---\n\nHello \\*world\\*\n');
  });

  it('imports one file as a draft page and opens it', async () => {
    await browser.get('/admin/spaces/1/pages');
    const response = await browser.upload('/admin/spaces/1/import', [
      {
        name: 'setup-guide.md',
        data: Buffer.from('---\ndescription: How to\n---\n\n## Step one\n\n- [x] done\n'),
      },
    ]);
    expect(response.statusCode).toBe(303);
    const id = Number(/pages\/(\d+)\/edit/.exec(response.headers.location ?? '')?.[1]);
    const editor = await browser.get(`/admin/pages/${id}/edit`);
    expect(editor.body).toContain('setup guide');
    expect(editor.body).toContain('How to');
    expect(editor.body).toContain('taskItem');
    expect(editor.body).toContain('data-state="draft"');
  });

  it('imports several files side by side', async () => {
    await browser.get('/admin/spaces/1/pages');
    const response = await browser.upload('/admin/spaces/1/import', [
      { name: 'a.md', data: Buffer.from('# Alpha\n\nA') },
      { name: 'b.markdown', data: Buffer.from('# Beta\n\nB') },
    ]);
    expect(response.statusCode).toBe(303);
    expect(response.headers.location).toBe('/admin/spaces/1/pages');
    const tree = await browser.get('/admin/spaces/1/pages');
    expect(tree.body).toContain('Alpha');
    expect(tree.body).toContain('Beta');
  });

  it('refuses files that are not Markdown text, creating nothing', async () => {
    await browser.get('/admin/spaces/1/pages');
    const response = await browser.upload('/admin/spaces/1/import', [
      { name: 'ok.md', data: Buffer.from('# Fine') },
      { name: 'photo.png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
    ]);
    expect(response.statusCode).toBe(400);
    expect(response.body).toContain('isn&#39;t a Markdown file');
    expect(response.body).not.toContain('>Fine<');

    const binary = await browser.upload('/admin/spaces/1/import', [
      { name: 'bad.md', data: Buffer.from([0xff, 0xfe, 0x00]) },
    ]);
    expect(binary.statusCode).toBe(400);
    expect(binary.body).toContain('readable text');
  });

  it('needs the CSRF token before reading files', async () => {
    await browser.get('/admin/spaces/1/pages');
    const response = await browser.upload(
      '/admin/spaces/1/import',
      [{ name: 'a.md', data: Buffer.from('# A') }],
      { csrf: 'none' },
    );
    expect(response.statusCode).toBe(403);
  });
});
