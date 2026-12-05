/**
 * The block editor's screen and its JSON endpoints: autosave, publish and
 * unpublish, as the editor script calls them.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAssetResolver } from '../../src/shared/assets.js';
import { ASSETS_DIR } from '../../src/shared/paths.js';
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
  expect(created.headers.location).toMatch(/^\/admin\/pages\/\d+\/edit$/);
  pageId = Number(/(\d+)/.exec(created.headers.location ?? '')?.[1]);
});
afterEach(async () => {
  await t.app.close();
});

/** Opens the editor and returns the version it loaded. */
async function openEditor(): Promise<number> {
  const page = await browser.get(`/admin/pages/${pageId}/edit`);
  expect(page.statusCode).toBe(200);
  return Number(/data-version="(\d+)"/.exec(page.body)?.[1]);
}

const save = (body: object, options: { csrf?: string | null } = {}) =>
  browser.postJson(`/admin/api/pages/${pageId}/draft`, body, { ...options, method: 'PUT' });

describe('editor screen', () => {
  it('loads the draft and labels into escaped data attributes', async () => {
    const version = await openEditor();
    await save({
      title: 'Intro',
      description: '',
      doc: doc('"><script>alert(1)</script>'),
      baseVersion: version,
    });
    const page = await browser.get(`/admin/pages/${pageId}/edit`);
    expect(page.body).toContain('data-editor');
    expect(page.body).toContain('data-labels="{&quot;titleLabel&quot;:&quot;Title&quot;');
    expect(page.body).not.toContain('<script>alert(1)</script>');
    expect(page.body).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    const editorScript = createAssetResolver(ASSETS_DIR, false)('editor.js');
    expect(page.body).toContain(`<script type="module" src="${editorScript}"></script>`);
  });
});

describe('autosave', () => {
  it('saves title, description and cleaned content', async () => {
    const version = await openEditor();
    const response = await save({
      title: 'Introduction',
      description: 'Start here.',
      doc: {
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] },
          { type: 'html', attrs: { x: {} } },
        ],
      },
      baseVersion: version,
    });
    expect(response.statusCode).toBe(200);
    const body = response.json<{ state: string; version: number }>();
    expect(body.state).toBe('draft');
    expect(body.version).toBeGreaterThan(version);

    const row = t.db
      .prepare('SELECT title, description, draft_json FROM pages WHERE id = ?')
      .get(pageId) as {
      title: string;
      description: string;
      draft_json: string;
    };
    expect(row.title).toBe('Introduction');
    expect(row.description).toBe('Start here.');
    // Unknown nodes are kept in the draft JSON (with cleaned attributes) but never rendered.
    expect(JSON.parse(row.draft_json)).toMatchObject({
      type: 'doc',
      content: [{ type: 'paragraph' }, { type: 'html' }],
    });
  });

  it('refuses to overwrite changes made elsewhere', async () => {
    const version = await openEditor();
    expect(
      (await save({ title: 'Tab one', doc: doc('one'), baseVersion: version })).statusCode,
    ).toBe(200);
    const stale = await save({ title: 'Tab two', doc: doc('two'), baseVersion: version });
    expect(stale.statusCode).toBe(409);
    expect(t.db.prepare('SELECT title FROM pages WHERE id = ?').get(pageId)).toEqual({
      title: 'Tab one',
    });
  });

  it('needs the CSRF header and a document', async () => {
    const version = await openEditor();
    expect(
      (await save({ title: 'X', doc: doc('x'), baseVersion: version }, { csrf: null })).statusCode,
    ).toBe(403);
    expect((await save({ title: 'X', baseVersion: version })).statusCode).toBe(400);
  });
});

describe('publishing from the editor', () => {
  it('publishes the saved draft, then reports later edits as unpublished changes', async () => {
    const version = await openEditor();
    await save({
      title: 'Intro',
      description: '',
      doc: doc('First version'),
      baseVersion: version,
    });
    const published = await browser.postJson(`/admin/api/pages/${pageId}/publish`, {});
    expect(published.json()).toMatchObject({ state: 'published' });
    expect((await new TestClient(t.app).get('/guides/intro')).body).toContain('First version');

    const next = published.json<{ version: number }>().version;
    const edited = await save({
      title: 'Intro',
      description: '',
      doc: doc('Second version'),
      baseVersion: next,
    });
    expect(edited.json()).toMatchObject({ state: 'changes' });
    // Readers still see the published version.
    expect((await new TestClient(t.app).get('/guides/intro')).body).toContain('First version');

    const off = await browser.postJson(`/admin/api/pages/${pageId}/unpublish`, {});
    expect(off.json()).toMatchObject({ state: 'draft' });
    expect((await new TestClient(t.app).get('/guides/intro')).statusCode).toBe(404);
  });

  it('publishes code blocks highlighted', async () => {
    const version = await openEditor();
    await save({
      title: 'Intro',
      description: '',
      doc: {
        type: 'doc',
        content: [
          {
            type: 'codeBlock',
            attrs: { language: 'python', filename: 'hello.py' },
            content: [{ type: 'text', text: 'def hello():\n    return "hi"' }],
          },
        ],
      },
      baseVersion: version,
    });
    await browser.postJson(`/admin/api/pages/${pageId}/publish`, {});
    const html = (await new TestClient(t.app).get('/guides/intro')).body;
    expect(html).toContain('<span class="code__filename">hello.py</span>');
    expect(html).toContain('<span class="code__language">Python</span>');
    expect(html).toContain('<span class="tok-keyword">def</span>');
  });

  it("won't publish a page without a title", async () => {
    const version = await openEditor();
    await save({ title: '', description: '', doc: doc('Text'), baseVersion: version });
    const response = await browser.postJson(`/admin/api/pages/${pageId}/publish`, {});
    expect(response.statusCode).toBe(400);
    expect(response.json()).toMatchObject({
      error: { message: 'Give the page a title before publishing it.' },
    });
  });
});
