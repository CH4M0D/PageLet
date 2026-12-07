/**
 * The editor's video lookup (POST /admin/api/videos) against a fake web:
 * the title and thumbnail come from the video site once, the thumbnail is
 * kept in the media library, and readers' pages never point anywhere else.
 */
import sharp from 'sharp';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, createUser, type TestApp } from '../helpers/app.js';
import { TestClient } from '../helpers/client.js';

const PASSWORD = 'correct horse battery';
const ID = 'dQw4w9WgXcQ';
const WATCH = `https://www.youtube.com/watch?v=${ID}`;
const OEMBED = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(WATCH)}`;
const MAXRES = `https://i.ytimg.com/vi/${ID}/maxresdefault.jpg`;
const HQ = `https://i.ytimg.com/vi/${ID}/hqdefault.jpg`;

let t: TestApp;
let browser: TestClient;
let jpeg: Buffer;

beforeAll(async () => {
  jpeg = await sharp({
    create: { width: 1280, height: 720, channels: 3, background: { r: 20, g: 40, b: 80 } },
  })
    .jpeg()
    .toBuffer();
});

beforeEach(async () => {
  t = await createTestApp();
  await createUser(t.db, { email: 'ed@example.com', password: PASSWORD, role: 'editor' });
  browser = new TestClient(t.app);
  await browser.login('ed@example.com', PASSWORD);
  await browser.get('/admin');
});
afterEach(async () => {
  await t.app.close();
});

const oembed = (fields: object) => ({ status: 200, body: JSON.stringify(fields) });
const image = () => ({ status: 200, body: jpeg, type: 'image/jpeg' });
const lookup = (url: string, options: { csrf?: string | null } = {}) =>
  browser.postJson('/admin/api/videos', { url }, options);

interface Answer {
  video: { url: string; title: string; thumbnail: string | null };
}

describe('video lookup', () => {
  it('gets the title and stores the thumbnail in the media library', async () => {
    t.web.set(OEMBED, oembed({ title: 'Never  gonna\ngive', thumbnail_url: HQ }));
    t.web.set(MAXRES, image());
    const response = await lookup(`https://youtu.be/${ID}`);
    expect(response.statusCode).toBe(200);
    const { video } = response.json<Answer>();
    expect(video.url).toBe(WATCH);
    expect(video.title).toBe('Never gonna give');
    expect(video.thumbnail).toMatch(/^\/media\/[a-f0-9]{24}\.jpg$/);
    expect(t.webRequests).toEqual([OEMBED, MAXRES]);

    const library = await browser.get('/admin/api/media?q=youtube');
    expect(library.json<{ items: { originalName: string; alt: string }[] }>().items).toEqual([
      expect.objectContaining({ originalName: `youtube-${ID}`, alt: 'Never gonna give' }),
    ]);

    // The same video again reuses the stored thumbnail.
    const again = (await lookup(WATCH)).json<Answer>();
    expect(again.video.thumbnail).toBe(video.thumbnail);
    expect(t.webRequests).toEqual([OEMBED, MAXRES, OEMBED]);
  });

  it("falls back to the site's own thumbnail, but only from the video site's image host", async () => {
    t.web.set(OEMBED, oembed({ title: 'x', thumbnail_url: HQ }));
    t.web.set(MAXRES, { status: 404, body: '' });
    t.web.set(HQ, image());
    expect((await lookup(WATCH)).json<Answer>().video.thumbnail).toMatch(/^\/media\//);

    const other = await createTestApp();
    try {
      const client = new TestClient(other.app);
      await createUser(other.db, { email: 'a@example.com', password: PASSWORD, role: 'admin' });
      await client.login('a@example.com', PASSWORD);
      await client.get('/admin');
      other.web.set(OEMBED, oembed({ title: 'x', thumbnail_url: 'https://evil.example/a.jpg' }));
      const answer = await client.postJson('/admin/api/videos', { url: WATCH });
      expect(answer.json<Answer>().video.thumbnail).toBeNull();
      expect(other.webRequests).not.toContain('https://evil.example/a.jpg');
    } finally {
      await other.app.close();
    }
  });

  it('says so when the video is private, deleted or not embeddable', async () => {
    t.web.set(OEMBED, { status: 401, body: 'Unauthorized' });
    const response = await lookup(WATCH);
    expect(response.statusCode).toBe(400);
    expect(response.body).toContain("can't be found or can't be embedded");
  });

  it('still adds the video when the site cannot be reached', async () => {
    const response = await lookup(WATCH);
    expect(response.statusCode).toBe(200);
    expect(response.json<Answer>().video).toEqual({ url: WATCH, title: '', thumbnail: null });
  });

  it('accepts only YouTube and Vimeo links, from signed-in editors', async () => {
    const other = await lookup('https://example.com/video.mp4');
    expect(other.statusCode).toBe(400);
    expect(other.body).toContain('YouTube or Vimeo');
    expect(t.webRequests).toEqual([]);

    expect((await lookup(WATCH, { csrf: null })).statusCode).toBe(403);
    const guest = await new TestClient(t.app).postJson('/admin/api/videos', { url: WATCH });
    expect([401, 403]).toContain(guest.statusCode);
  });
});

describe('a published page with a video', () => {
  it('shows the stored thumbnail to readers, with a CSP that allows only the players', async () => {
    t.web.set(OEMBED, oembed({ title: 'Demo', thumbnail_url: HQ }));
    t.web.set(MAXRES, image());
    const { video } = (await lookup(WATCH)).json<Answer>();
    const thumbnail = video.thumbnail ?? '';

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
    const pageId = Number(/(\d+)/.exec(created.headers.location ?? '')?.[1]);
    const editor = await browser.get(`/admin/pages/${pageId}/edit`);
    const version = Number(/data-version="(\d+)"/.exec(editor.body)?.[1]);
    await browser.postJson(
      `/admin/api/pages/${pageId}/draft`,
      {
        title: 'Intro',
        description: '',
        doc: { type: 'doc', content: [{ type: 'video', attrs: { ...video, title: 'Demo' } }] },
        baseVersion: version,
      },
      { method: 'PUT' },
    );

    const reader = new TestClient(t.app);
    // Not public before the page is.
    expect((await reader.get(thumbnail)).statusCode).toBe(404);
    await browser.postJson(`/admin/api/pages/${pageId}/publish`, {});

    const page = await reader.get('/guides/intro');
    expect(page.body).toContain(`<img class="video__thumb" src="${thumbnail}"`);
    expect(page.body).toContain('data-video-src="https://www.youtube-nocookie.com/embed/');
    expect(String(page.headers['content-security-policy'])).toContain(
      "frame-src 'self' https://www.youtube-nocookie.com https://player.vimeo.com",
    );
    expect((await reader.get(thumbnail)).statusCode).toBe(200);
  });
});
