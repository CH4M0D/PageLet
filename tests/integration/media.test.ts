/**
 * The media library through HTTP: uploading (plain form and script), the
 * checks every upload must pass, serving, alt text, search, "in use"
 * tracking and deleting.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import { openDatabase } from '../../src/db/connection.js';
import { loadMigrations, migrate } from '../../src/db/migrate.js';
import { MIGRATIONS_DIR } from '../../src/shared/paths.js';
import { createTestApp, createUser, type TestApp } from '../helpers/app.js';
import { TestClient } from '../helpers/client.js';

const PASSWORD = 'correct horse battery';

let t: TestApp;

afterEach(async () => {
  await t.app.close();
});

async function start(
  options: { role?: 'owner' | 'editor'; settings?: Record<string, unknown> } = {},
): Promise<TestClient> {
  t = await createTestApp(options.settings ? { settings: options.settings } : {});
  await createUser(t.db, {
    email: 'user@example.com',
    password: PASSWORD,
    role: options.role ?? 'owner',
  });
  const browser = new TestClient(t.app);
  await browser.login('user@example.com', PASSWORD);
  await browser.get('/admin/media');
  return browser;
}

const png = (width = 40, height = 30) =>
  sharp({ create: { width, height, channels: 3, background: '#0f6e74' } })
    .png()
    .toBuffer();

interface MediaJson {
  id: number;
  filename: string;
  originalName: string;
  url: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  mime: string;
  alt: string;
  useCount: number;
}

async function uploadJson(browser: TestClient, name: string, data: Buffer): Promise<MediaJson> {
  const response = await browser.upload('/admin/api/media', [{ name, data, field: 'file' }], {
    csrf: 'header',
    accept: 'application/json',
  });
  expect(response.statusCode).toBe(200);
  return response.json<{ media: MediaJson }>().media;
}

const storedFiles = () => {
  const dir = t.config.mediaDir;
  return (name: string) => existsSync(path.join(dir, name));
};

describe('uploading', () => {
  it('accepts images from the plain upload form and serves them', async () => {
    const browser = await start();
    const response = await browser.upload('/admin/media', [
      { name: 'diagram.png', data: await png() },
      { name: 'second.png', data: await png(10, 10) },
    ]);
    expect(response.statusCode).toBe(303);
    expect(response.headers.location).toBe('/admin/media');

    const library = await browser.get('/admin/media');
    expect(library.body).toContain('Images uploaded');
    expect(library.body).toContain('diagram.png');
    expect(library.body).toContain('2 images');
    const url = /href="(\/media\/[a-f0-9]{24}\.png)"/.exec(library.body)?.[1] ?? '';
    expect(url).not.toBe('');

    // Signed in, the editor and library can show it.
    const file = await browser.get(url);
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
  });

  it('accepts one image from a script, with the token in a header', async () => {
    const browser = await start();
    const media = await uploadJson(browser, 'shot.png', await png(40, 30));
    expect(media).toMatchObject({ width: 40, height: 30, mime: 'image/png', alt: '' });
    // A random name, never the uploaded one.
    expect(media.filename).toMatch(/^[a-f0-9]{24}\.png$/);
    expect(media.url).toBe(`/media/${media.filename}`);
    expect(media.originalName).toBe('shot.png');
    const thumb = await browser.get(media.thumbnailUrl);
    expect(thumb.statusCode).toBe(200);
    expect(thumb.headers['content-type']).toBe('image/webp');
  });

  it('scales large images down and removes hidden details like location', async () => {
    const browser = await start();
    const photo = await sharp({
      create: { width: 3600, height: 1200, channels: 3, background: '#888' },
    })
      .jpeg()
      .withExif({ IFD0: { ImageDescription: 'taken at home', Make: 'SecretCam' } })
      .toBuffer();
    expect((await sharp(photo).metadata()).exif).toBeDefined();

    const media = await uploadJson(browser, 'photo.jpg', photo);
    expect(media).toMatchObject({ width: 2400, height: 800, mime: 'image/jpeg' });
    const stored = await sharp(path.join(t.config.mediaDir, media.filename)).metadata();
    expect(stored.width).toBe(2400);
    expect(stored.exif).toBeUndefined();
  });

  it('keeps only the file name from a path', async () => {
    const browser = await start();
    const media = await uploadJson(browser, 'C:\\Users\\me\\..\\secret\\plan.png', await png());
    expect(media.originalName).toBe('plan.png');
  });

  it('refuses SVG, files that only pretend to be images, and other types', async () => {
    const browser = await start();
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    const fakeGif = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(200, 7)]);
    const pdf = Buffer.from('%PDF-1.7 not an image');
    for (const [name, data] of [
      ['logo.svg', svg],
      ['fake.gif', fakeGif],
      ['doc.png', pdf],
    ] as const) {
      const response = await browser.upload('/admin/api/media', [{ name, data, field: 'file' }], {
        csrf: 'header',
        accept: 'application/json',
      });
      expect(response.statusCode, name).toBe(400);
      expect(response.json<{ error: { message: string } }>().error.message).toContain(
        "isn't a PNG, JPEG, WebP or GIF",
      );
    }
    // The plain form shows the same message on the page.
    const form = await browser.upload('/admin/media', [{ name: 'logo.svg', data: svg }]);
    expect(form.statusCode).toBe(400);
    expect(form.body).toContain('SVG files aren');
    expect((await browser.get('/admin/media')).body).toContain('No images yet');
  });

  it('refuses files over the size limit', async () => {
    const browser = await start({ settings: { 'media.maxUploadMb': 1 } });
    const big = Buffer.concat([await png(), Buffer.alloc(1.5 * 1024 * 1024)]);
    const response = await browser.upload(
      '/admin/api/media',
      [{ name: 'big.png', data: big, field: 'file' }],
      {
        csrf: 'header',
        accept: 'application/json',
      },
    );
    expect(response.statusCode).toBe(413);
    expect(response.json<{ error: { message: string } }>().error.message).toContain('1 MB');

    const form = await browser.upload('/admin/media', [{ name: 'big.png', data: big }]);
    expect(form.statusCode).toBe(413);
    expect(form.body).toContain('larger than 1 MB');
  });

  it('checks the CSRF token before reading any file', async () => {
    const browser = await start();
    const data = await png();
    // Token after the file: refused, nothing stored.
    expect(
      (await browser.upload('/admin/media', [{ name: 'a.png', data }], { csrf: 'last' }))
        .statusCode,
    ).toBe(403);
    expect(
      (await browser.upload('/admin/media', [{ name: 'a.png', data }], { csrf: 'none' }))
        .statusCode,
    ).toBe(403);
    // The script API never accepts the token as a form field.
    const api = await browser.upload('/admin/api/media', [{ name: 'a.png', data, field: 'file' }], {
      csrf: 'field',
      accept: 'application/json',
    });
    expect(api.statusCode).toBe(403);
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM media').get()).toEqual({ n: 0 });
  });

  it('needs a signed-in user', async () => {
    await start();
    const anonymous = new TestClient(t.app);
    await anonymous.get('/admin/login');
    const response = await anonymous.upload(
      '/admin/api/media',
      [{ name: 'a.png', data: await png(), field: 'file' }],
      {
        csrf: 'header',
        accept: 'application/json',
      },
    );
    expect([401, 403]).toContain(response.statusCode);
  });

  it('lets editors manage media', async () => {
    const browser = await start({ role: 'editor' });
    expect((await browser.get('/admin/media')).statusCode).toBe(200);
    await uploadJson(browser, 'by-editor.png', await png());
  });
});

describe('the library', () => {
  it('saves alt text and finds images by it', async () => {
    const browser = await start();
    const first = await uploadJson(browser, 'one.png', await png());
    await uploadJson(browser, 'two.png', await png());

    await browser.get('/admin/media');
    const saved = await browser.post(`/admin/media/${first.id}`, { alt: 'Network diagram' });
    expect(saved.statusCode).toBe(303);
    const found = await browser.get('/admin/media?q=network');
    expect(found.body).toContain('one.png');
    expect(found.body).not.toContain('two.png');
    expect(found.body).toContain('alt="Network diagram"');

    const api = await browser.postJson(
      `/admin/api/media/${first.id}`,
      { alt: '  Updated   text ' },
      { method: 'PATCH' },
    );
    expect(api.json<{ media: MediaJson }>().media.alt).toBe('Updated text');
    const list = await browser.get('/admin/api/media?q=two', { accept: 'application/json' });
    expect(list.json<{ items: MediaJson[] }>().items.map((m) => m.originalName)).toEqual([
      'two.png',
    ]);
  });

  it('warns before deleting an image a page uses, then removes its files', async () => {
    const browser = await start();
    const media = await uploadJson(browser, 'used.png', await png());

    await browser.get('/admin/spaces/new');
    const space = await browser.post('/admin/spaces', {
      title: 'Guides',
      slug: '',
      description: '',
      icon: '',
      visibility: 'public',
    });
    const spaceId = /\/admin\/spaces\/(\d+)\/pages/.exec(space.headers.location ?? '')?.[1] ?? '';
    await browser.get(`/admin/spaces/${spaceId}/pages`);
    const created = await browser.post(`/admin/spaces/${spaceId}/pages`, {
      title: 'Setup',
      parentId: '',
    });
    const pageId = /\/admin\/pages\/(\d+)/.exec(created.headers.location ?? '')?.[1] ?? '';
    await browser.get(`/admin/pages/${pageId}/edit`);
    const imageDoc = {
      type: 'doc',
      content: [
        {
          type: 'image',
          attrs: { src: media.url, alt: 'Router', naturalWidth: 40, naturalHeight: 30 },
        },
      ],
    };
    const save = await browser.postJson(
      `/admin/api/pages/${pageId}/draft`,
      { title: 'Setup', description: '', doc: imageDoc },
      { method: 'PUT' },
    );
    expect(save.statusCode).toBe(200);
    await browser.postJson(`/admin/api/pages/${pageId}/publish`, {});

    // Readers see the image with its size reserved.
    const page = await new TestClient(t.app).get('/guides/setup');
    expect(page.body).toContain(`<img src="${media.url}" alt="Router" width="40" height="30"`);

    const library = await browser.get('/admin/media');
    expect(library.body).toContain('Used on 1 page');
    const confirm = await browser.get(`/admin/media/${media.id}/delete`);
    expect(confirm.body).toContain('still used on these pages');
    expect(confirm.body).toContain(`/admin/pages/${pageId}/edit`);

    const exists = storedFiles();
    expect(exists(media.filename)).toBe(true);
    expect((await browser.post(`/admin/media/${media.id}/delete`)).statusCode).toBe(303);
    expect(exists(media.filename)).toBe(false);
    expect((await new TestClient(t.app).get(media.url)).statusCode).toBe(404);
    expect((await browser.get('/admin/media')).body).toContain('Image deleted');
  });

  it('stops counting an image once no version of the page uses it', async () => {
    const browser = await start();
    const media = await uploadJson(browser, 'temp.png', await png());
    await browser.get('/admin/spaces/new');
    const space = await browser.post('/admin/spaces', {
      title: 'Notes',
      slug: '',
      description: '',
      icon: '',
      visibility: 'public',
    });
    const spaceId = /\/admin\/spaces\/(\d+)\/pages/.exec(space.headers.location ?? '')?.[1] ?? '';
    await browser.get(`/admin/spaces/${spaceId}/pages`);
    const created = await browser.post(`/admin/spaces/${spaceId}/pages`, {
      title: 'Draft',
      parentId: '',
    });
    const pageId = /\/admin\/pages\/(\d+)/.exec(created.headers.location ?? '')?.[1] ?? '';
    await browser.get(`/admin/pages/${pageId}/edit`);
    const draft = (content: unknown[]) =>
      browser.postJson(
        `/admin/api/pages/${pageId}/draft`,
        { title: 'Draft', description: '', doc: { type: 'doc', content } },
        { method: 'PUT' },
      );
    await draft([{ type: 'image', attrs: { src: media.url } }]);
    expect(
      (await browser.get(`/admin/api/media`, { accept: 'application/json' })).json<{
        items: MediaJson[];
      }>().items[0]?.useCount,
    ).toBe(1);
    await draft([{ type: 'paragraph' }]);
    expect(
      (await browser.get(`/admin/api/media`, { accept: 'application/json' })).json<{
        items: MediaJson[];
      }>().items[0]?.useCount,
    ).toBe(0);
  });
});

describe('serving', () => {
  it('serves nothing outside the media folder', async () => {
    await start();
    const anonymous = new TestClient(t.app);
    for (const url of ['/media/../pagelet.db', '/media/%2e%2e/pagelet.db', '/media/.hidden']) {
      expect((await anonymous.get(url)).statusCode, url).toBe(404);
    }
  });
});

describe('who can open an image', () => {
  /** Space, page and editor helpers, through the admin like a person would. */
  function site(browser: TestClient) {
    const id = (pattern: RegExp, location: string | undefined): string =>
      pattern.exec(location ?? '')?.[1] ?? '';
    return {
      async space(title: string, visibility: 'public' | 'private' = 'public'): Promise<string> {
        await browser.get('/admin/spaces/new');
        const response = await browser.post('/admin/spaces', {
          title,
          slug: '',
          description: '',
          icon: '',
          visibility,
        });
        return id(/\/admin\/spaces\/(\d+)\/pages/, response.headers.location);
      },
      async page(spaceId: string, title: string, parentId = ''): Promise<string> {
        await browser.get(`/admin/spaces/${spaceId}/pages`);
        const response = await browser.post(`/admin/spaces/${spaceId}/pages`, { title, parentId });
        return id(/\/admin\/pages\/(\d+)/, response.headers.location);
      },
      async draft(pageId: string, images: MediaJson[]): Promise<void> {
        await browser.get(`/admin/pages/${pageId}/edit`);
        const content = images.length
          ? images.map((m) => ({ type: 'image', attrs: { src: m.url, alt: '' } }))
          : [{ type: 'paragraph' }];
        const response = await browser.postJson(
          `/admin/api/pages/${pageId}/draft`,
          { title: `Page ${pageId}`, description: '', doc: { type: 'doc', content } },
          { method: 'PUT' },
        );
        expect(response.statusCode).toBe(200);
      },
      async publish(pageId: string): Promise<void> {
        expect((await browser.postJson(`/admin/api/pages/${pageId}/publish`, {})).statusCode).toBe(
          200,
        );
      },
      async unpublish(pageId: string): Promise<void> {
        expect(
          (await browser.postJson(`/admin/api/pages/${pageId}/unpublish`, {})).statusCode,
        ).toBe(200);
      },
    };
  }

  const anonymousStatus = async (url: string): Promise<number> =>
    (await new TestClient(t.app).get(url)).statusCode;

  it('hides images that no published page shows, except from signed-in users', async () => {
    const browser = await start();
    const s = site(browser);
    const media = await uploadJson(browser, 'new.png', await png());
    // Uploaded but unused: only signed-in users can open it, or its thumbnail.
    expect(await anonymousStatus(media.url)).toBe(404);
    expect(await anonymousStatus(media.thumbnailUrl)).toBe(404);
    expect((await browser.get(media.url)).statusCode).toBe(200);
    expect((await browser.get(media.thumbnailUrl)).statusCode).toBe(200);

    // In a draft only.
    const pageId = await s.page(await s.space('Guides'), 'Setup');
    await s.draft(pageId, [media]);
    expect(await anonymousStatus(media.url)).toBe(404);

    // Published: now anyone can open it, but browsers must check back each time.
    await s.publish(pageId);
    const file = await new TestClient(t.app).get(media.url);
    expect(file.statusCode).toBe(200);
    expect(file.headers['cache-control']).toBe('public, max-age=0, must-revalidate');
    const again = await new TestClient(t.app).get(media.url, {
      'if-none-match': String(file.headers.etag),
    });
    expect(again.statusCode).toBe(304);
    // Thumbnails stay admin-only.
    expect(await anonymousStatus(media.thumbnailUrl)).toBe(404);

    // Unpublished: hidden again, at once.
    await s.unpublish(pageId);
    expect(await anonymousStatus(media.url)).toBe(404);
  });

  it('shows only what the published version uses, not later draft edits', async () => {
    const browser = await start();
    const s = site(browser);
    const before = await uploadJson(browser, 'before.png', await png());
    const after = await uploadJson(browser, 'after.png', await png());
    const pageId = await s.page(await s.space('Guides'), 'Setup');
    await s.draft(pageId, [before]);
    await s.publish(pageId);

    // Swapped in the draft only: readers still see the old image, not the new one.
    await s.draft(pageId, [after]);
    expect(await anonymousStatus(before.url)).toBe(200);
    expect(await anonymousStatus(after.url)).toBe(404);

    // Published: the swap applies to images too.
    await s.publish(pageId);
    expect(await anonymousStatus(before.url)).toBe(404);
    expect(await anonymousStatus(after.url)).toBe(200);
  });

  it('hides images on private, scheduled and hidden-parent pages', async () => {
    const browser = await start();
    const s = site(browser);
    const privateImage = await uploadJson(browser, 'private.png', await png());
    const scheduledImage = await uploadJson(browser, 'scheduled.png', await png());
    const orphanImage = await uploadJson(browser, 'orphan.png', await png());

    const team = await s.page(await s.space('Team', 'private'), 'Handbook');
    await s.draft(team, [privateImage]);
    await s.publish(team);

    const guides = await s.space('Guides');
    const soon = await s.page(guides, 'Soon');
    await s.draft(soon, [scheduledImage]);
    await s.publish(soon);
    t.db
      .prepare('UPDATE pages SET publish_at = ? WHERE id = ?')
      .run(t.clock() + 3_600_000, Number(soon));

    const parent = await s.page(guides, 'Parent');
    const child = await s.page(guides, 'Child', parent);
    await s.draft(child, [orphanImage]);
    await s.publish(child);

    for (const media of [privateImage, scheduledImage, orphanImage]) {
      expect(await anonymousStatus(media.url), media.originalName).toBe(404);
      // Signed-in users can read private spaces, so they can see these too.
      expect((await browser.get(media.url)).statusCode, media.originalName).toBe(200);
    }

    // When the scheduled time comes, its image goes live with the page.
    t.clock.advance(3_600_000);
    expect(await anonymousStatus(scheduledImage.url)).toBe(200);
    // Publishing the parent makes the child, and its image, visible.
    await s.publish(parent);
    expect(await anonymousStatus(orphanImage.url)).toBe(200);
  });

  it('serves the same "not found" for missing files and odd names', async () => {
    await start();
    for (const url of [
      '/media/0123456789abcdef01234567.png',
      '/media/thumbs/0123456789abcdef01234567.webp',
      '/media/NOTHEX.png',
    ]) {
      expect(await anonymousStatus(url), url).toBe(404);
    }
  });
});

describe('upgrading an existing site', () => {
  it('marks images that published pages already show', async () => {
    t = await createTestApp(); // closed by afterEach; this test uses its own database
    const db = openDatabase(':memory:');
    const all = loadMigrations(MIGRATIONS_DIR);
    await migrate(
      db,
      all.filter((m) => m.version === 1),
    );
    db.exec(`
      INSERT INTO users (id, email, name, role, password_hash, created_at, updated_at)
        VALUES (1, 'o@example.com', 'O', 'owner', 'x', 0, 0);
      INSERT INTO spaces (id, slug, title, position, created_at, updated_at) VALUES (1, 'g', 'G', 0, 0, 0);
      INSERT INTO pages (id, space_id, slug, title, position, draft_updated_at, created_at, updated_at, published_json)
        VALUES (1, 1, 'a', 'A', 0, 0, 0, 0, '{"type":"doc","content":[{"type":"image","attrs":{"src":"/media/aaaaaaaaaaaaaaaaaaaaaaaa.png"}}]}'),
               (2, 1, 'b', 'B', 1, 0, 0, 0, NULL);
      INSERT INTO media (id, filename, original_name, mime, size, width, height, created_at)
        VALUES (1, 'aaaaaaaaaaaaaaaaaaaaaaaa.png', 'a.png', 'image/png', 1, 1, 1, 0);
      INSERT INTO page_media (page_id, media_id) VALUES (1, 1), (2, 1);
    `);
    await migrate(db, all);
    expect(
      db.prepare('SELECT page_id AS pageId, published FROM page_media ORDER BY page_id').all(),
    ).toEqual([
      { pageId: 1, published: 1 },
      { pageId: 2, published: 0 },
    ]);
    db.close();
  });
});
