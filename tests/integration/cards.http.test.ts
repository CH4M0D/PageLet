/**
 * The card layout and feature images through HTTP: sections in the sidebar,
 * pages as cards on the home, section and tag pages, and a feature image that
 * readers only see once the page is published.
 */
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, createUser, type TestApp } from '../helpers/app.js';
import { TestClient } from '../helpers/client.js';

const PASSWORD = 'correct horse battery';

let t: TestApp;
let owner: TestClient;
let pageId: number;

const doc = (text: string) => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

async function createSpace(title: string, visibility: 'public' | 'private'): Promise<number> {
  await owner.get('/admin/spaces/new');
  const response = await owner.post('/admin/spaces', {
    title,
    slug: '',
    description: `About ${title}`,
    icon: '',
    visibility,
  });
  return Number(/\/admin\/spaces\/(\d+)\/pages/.exec(response.headers.location ?? '')?.[1]);
}

async function createPage(spaceId: number, title: string): Promise<number> {
  await owner.get(`/admin/spaces/${spaceId}/pages`);
  const response = await owner.post(`/admin/spaces/${spaceId}/pages`, { title, parentId: '' });
  return Number(/\/admin\/pages\/(\d+)/.exec(response.headers.location ?? '')?.[1]);
}

async function upload(): Promise<string> {
  await owner.get('/admin/media');
  const data = await sharp({
    create: { width: 40, height: 30, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  })
    .png()
    .toBuffer();
  const response = await owner.upload(
    '/admin/api/media',
    [{ name: 'cover.png', data, field: 'file' }],
    {
      csrf: 'header',
      accept: 'application/json',
    },
  );
  expect(response.statusCode).toBe(200);
  return response.json<{ media: { url: string } }>().media.url;
}

async function save(body: Record<string, unknown>) {
  const page = await owner.get(`/admin/pages/${pageId}/edit`);
  const version = Number(/data-version="(\d+)"/.exec(page.body)?.[1]);
  return owner.postJson(
    `/admin/api/pages/${pageId}/draft`,
    {
      title: 'Intro',
      description: 'Start here.',
      doc: doc('Hello'),
      baseVersion: version,
      ...body,
    },
    { method: 'PUT' },
  );
}

const publish = () => owner.postJson(`/admin/api/pages/${pageId}/publish`, {});

beforeEach(async () => {
  t = await createTestApp();
  await createUser(t.db, { email: 'owner@example.com', password: PASSWORD, role: 'owner' });
  owner = new TestClient(t.app);
  await owner.login('owner@example.com', PASSWORD);
  const guides = await createSpace('Guides', 'public');
  await createSpace('Team', 'private');
  pageId = await createPage(guides, 'Intro');
});

afterEach(async () => {
  await t.app.close();
});

describe('feature image', () => {
  it('shows the image on the card only once the page is published', async () => {
    const url = await upload();
    expect((await save({ image: url })).statusCode).toBe(200);
    const editor = await owner.get(`/admin/pages/${pageId}/edit`);
    expect(editor.body).toContain(`data-src="${url}"`);

    // Saved but not published: readers see neither the page nor the image.
    const reader = new TestClient(t.app);
    expect((await reader.get(url)).statusCode).toBe(404);

    expect((await publish()).statusCode).toBe(200);
    const home = await reader.get('/');
    expect(home.body).toContain(`<img src="${url}" alt="" loading="lazy"`);
    expect(home.body).toContain('class="card__author"');
    expect((await reader.get(url)).statusCode).toBe(200);

    // A new image stays a draft; the card keeps the published one.
    const second = await upload();
    await save({ image: second });
    expect((await reader.get('/guides')).body).toContain(`src="${url}"`);
    expect((await reader.get(second)).statusCode).toBe(404);
  });

  it('keeps the image when a save leaves it out, and removes it with null', async () => {
    const url = await upload();
    await save({ image: url });
    await save({});
    const row = () =>
      t.db.prepare('SELECT feature_image AS image FROM pages WHERE id = ?').get(pageId) as {
        image: string | null;
      };
    expect(row().image).toBe(url.replace('/media/', ''));
    await save({ image: null });
    expect(row().image).toBeNull();
  });

  it('refuses an image that is not in the media library', async () => {
    const response = await save({ image: '/media/0123456789abcdef01234567.png' });
    expect(response.statusCode).toBe(400);
    expect((await save({ image: 'https://example.com/x.png' })).statusCode).toBe(400);
  });
});

describe('cards and sidebar', () => {
  it('lists the sections a reader may see in the sidebar and as cards', async () => {
    await save({});
    await publish();
    const home = await new TestClient(t.app).get('/');
    expect(home.body).toContain('class="sidebar__spaces"');
    expect(home.body).toContain('class="sidebar__link" href="/guides"');
    expect(home.body).not.toContain('href="/team"');
    expect(home.body).toContain('class="card card--space"');
    expect(home.body).toContain('1 page');
    // No image: a soft placeholder with the section's first letter.
    expect(home.body).toContain('card__media--empty');

    const signedIn = await owner.get('/');
    expect(signedIn.body).toContain('href="/team"');
  });

  it('shows a section page as cards, with its tree open in the sidebar', async () => {
    await save({});
    await publish();
    const space = await new TestClient(t.app).get('/guides');
    expect(space.body).toContain('class="card__link" href="/guides/intro"');
    expect(space.body).toContain('Start here.');
    expect(space.body).toMatch(/class="sidebar__link" href="\/guides" aria-current="page"/);

    const page = await new TestClient(t.app).get('/guides/intro');
    expect(page.body).toMatch(/class="sidebar__link" href="\/guides" aria-current="true"/);
    expect(page.body).toMatch(/class="tree/);
  });

  it('shows the pages under a tag as cards with the tag pill', async () => {
    await owner.get(`/admin/pages/${pageId}`);
    await owner.post(`/admin/pages/${pageId}`, {
      title: 'Intro',
      slug: 'intro',
      description: 'Start here.',
      tags: 'Linux',
    });
    await publish();
    const tag = await new TestClient(t.app).get('/tags/linux');
    expect(tag.body).toContain('class="card__link" href="/guides/intro"');
    expect(tag.body).toMatch(/class="card__tag card__tag--[1-6]">Linux</);
  });
});
