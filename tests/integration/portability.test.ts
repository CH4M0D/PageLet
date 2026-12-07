/**
 * Export everything as a .zip, and import it into an empty site: a full
 * round trip, plus the checks that keep a bad or hostile file from changing
 * anything.
 */
import sharp from 'sharp';
import { afterEach, describe, expect, it } from 'vitest';
import yauzl from 'yauzl';
import yazl from 'yazl';
import { DAY } from '../../src/shared/time.js';
import { createTestApp, createUser, type TestApp } from '../helpers/app.js';
import { TestClient } from '../helpers/client.js';
import { createContent } from '../helpers/content.js';

const OWNER_PASSWORD = 'x'.repeat(12);
const VIDEO_ID = 'aqz-KE-bpKQ';

const apps: TestApp[] = [];
afterEach(async () => {
  for (const t of apps.splice(0)) await t.app.close();
});

async function newApp(settings?: Record<string, unknown>): Promise<TestApp> {
  const t = await createTestApp(settings ? { settings } : {});
  apps.push(t);
  return t;
}

const png = (r: number) =>
  sharp({ create: { width: 64, height: 48, channels: 3, background: { r, g: 90, b: 40 } } })
    .png()
    .toBuffer();

/** Names and contents of every file in a zip. */
function unzip(data: Buffer): Promise<Map<string, Buffer>> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(data, { lazyEntries: true }, (error, zip) => {
      if (error) {
        reject(error);
        return;
      }
      const files = new Map<string, Buffer>();
      zip.on('entry', (entry: yauzl.Entry) => {
        zip.openReadStream(entry, (problem, stream) => {
          if (problem) {
            reject(problem);
            return;
          }
          const chunks: Buffer[] = [];
          stream.on('data', (chunk: Buffer) => chunks.push(chunk));
          stream.on('end', () => {
            files.set(entry.fileName, Buffer.concat(chunks));
            zip.readEntry();
          });
        });
      });
      zip.on('end', () => {
        resolve(files);
      });
      zip.readEntry();
    });
  });
}

function zipOf(files: Record<string, string | Buffer>): Promise<Buffer> {
  const zip = new yazl.ZipFile();
  for (const [name, content] of Object.entries(files)) {
    zip.addBuffer(typeof content === 'string' ? Buffer.from(content) : content, name);
  }
  zip.end();
  const chunks: Buffer[] = [];
  return new Promise((resolve, reject) => {
    zip.outputStream.on('data', (chunk: Buffer) => chunks.push(chunk));
    zip.outputStream.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    zip.outputStream.on('error', reject);
  });
}

/** A site with a bit of everything in it. */
async function sourceSite() {
  const t = await newApp({
    'site.name': 'Linux Notes',
    'seo.hide': true,
    'appearance.accent': '#aa3300',
    'appearance.footerText': 'Made with care',
  });
  const c = await createContent({ db: t.db, clock: t.clock });
  const owner = new TestClient(t.app);
  await owner.login('owner@example.com', OWNER_PASSWORD);
  await owner.get('/admin/media');
  const upload = async (name: string, data: Buffer) =>
    (
      await owner.upload('/admin/api/media', [{ name, data }], {
        csrf: 'header',
        accept: 'application/json',
      })
    ).json<{ media: { id: number; filename: string } }>().media;
  const image = await upload('penguin.png', await png(200));
  await owner.postJson(
    `/admin/api/media/${String(image.id)}`,
    { alt: 'A penguin' },
    {
      method: 'PATCH',
    },
  );
  const thumb = await upload(`youtube-${VIDEO_ID}`, await png(10));

  const guides = c.space('Guides', { slug: 'guides' });
  const start = c.pages.create(c.owner, { spaceId: guides.id, parentId: null, title: 'Start' });
  c.pages.updateMeta(c.owner, start, {
    title: 'Getting started',
    slug: 'getting-started',
    description: 'First steps',
  });
  c.pages.saveDraft(c.owner, start, {
    title: 'Getting started',
    description: 'First steps',
    doc: {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Welcome aboard.' }] },
        {
          type: 'image',
          attrs: {
            src: `/media/${image.filename}`,
            alt: 'A penguin',
            caption: '',
            width: 'normal',
          },
        },
        {
          type: 'video',
          attrs: {
            url: `https://www.youtube.com/watch?v=${VIDEO_ID}`,
            title: 'Big Buck Bunny',
            thumbnail: `/media/${thumb.filename}`,
          },
        },
      ],
    },
  });
  c.pages.publish(c.owner, start);
  c.tags.setForPage(c.owner, start, 'Linux, basics');

  const install = c.page(guides.id, 'Install', { parentId: start, text: 'Run the installer.' });
  // Renamed after publishing: the old address redirects.
  c.pages.updateMeta(c.owner, install, { title: 'Install', slug: 'installing', description: '' });
  t.clock.advance(60_000);
  // Edited after publishing: readers still see the old text.
  c.pages.saveDraft(c.owner, install, {
    title: 'Install',
    description: '',
    doc: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Not ready yet.' }] }],
    },
  });
  c.page(guides.id, 'Drafty', { publish: false, text: 'Half written.' });
  const later = c.page(guides.id, 'Later', { publish: false, text: 'Coming soon.' });
  c.pages.schedule(c.owner, later, t.clock() + DAY);

  const team = c.space('Team', { slug: 'team', visibility: 'private' });
  c.page(team.id, 'Secret', { text: 'Only for us.' });

  return { t, owner, image, thumb, publishedAt: c.pages.get(start).publishedAt };
}

async function importInto(t: TestApp, zip: Buffer) {
  await createUser(t.db, { email: 'new@example.com', password: OWNER_PASSWORD, role: 'owner' });
  const client = new TestClient(t.app);
  await client.login('new@example.com', OWNER_PASSWORD);
  await client.get('/admin/import-export');
  const response = await client.upload(
    '/admin/import',
    [{ name: 'site.zip', data: zip, field: 'file', type: 'application/zip' }],
    { csrf: 'field' },
  );
  return { client, response };
}

describe('export', () => {
  it('writes every page as Markdown, with images and a site.json', async () => {
    const { owner, image } = await sourceSite();
    const response = await owner.get('/admin/export.zip');
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('application/zip');
    expect(response.headers['content-disposition']).toBe(
      'attachment; filename="linux-notes-export-20260115.zip"',
    );
    const files = await unzip(response.rawPayload);
    const names = [...files.keys()];
    expect(names.slice(0, 2)).toEqual(['site.json', 'README.txt']);
    expect(names).toEqual(
      expect.arrayContaining([
        'pages/guides/getting-started.md',
        'pages/guides/getting-started/installing.md',
        'pages/guides/getting-started/installing.draft.md',
        'pages/guides/drafty.md',
        'pages/guides/later.md',
        'pages/team/secret.md',
        `media/${image.filename}`,
      ]),
    );

    const start = files.get('pages/guides/getting-started.md')?.toString() ?? '';
    expect(start).toContain('title: "Getting started"');
    expect(start).toContain(`![A penguin](/media/${image.filename})`);
    // Live pages are exported as readers see them; the edits go beside them.
    expect(files.get('pages/guides/getting-started/installing.md')?.toString()).toContain(
      'Run the installer.',
    );
    expect(files.get('pages/guides/getting-started/installing.draft.md')?.toString()).toContain(
      'Not ready yet.',
    );

    const site = JSON.parse(files.get('site.json')?.toString() ?? '{}') as {
      settings: Record<string, unknown>;
      spaces: { slug: string; visibility: string; pages: { status: string; tags: string[] }[] }[];
      media: { alt: string }[];
      redirects: { from: string; page: string }[];
    };
    expect(site.settings['site.name']).toBe('Linux Notes');
    expect(site.settings).not.toHaveProperty('email.smtp');
    expect(site.spaces.map((s) => [s.slug, s.visibility])).toEqual([
      ['guides', 'public'],
      ['team', 'private'],
    ]);
    expect(site.spaces[0]?.pages.map((p) => p.status)).toEqual(['published', 'draft', 'scheduled']);
    expect(site.spaces[0]?.pages[0]?.tags).toEqual(['basics', 'Linux']);
    expect(site.media.map((m) => m.alt)).toContain('A penguin');
    expect(site.redirects).toEqual([
      {
        from: '/guides/getting-started/install',
        page: 'pages/guides/getting-started/installing.md',
      },
    ]);
  });

  it('is for owners and admins', async () => {
    const t = await newApp();
    await createUser(t.db, { email: 'ed@example.com', password: OWNER_PASSWORD, role: 'editor' });
    const editor = new TestClient(t.app);
    await editor.login('ed@example.com', OWNER_PASSWORD);
    expect((await editor.get('/admin/export.zip')).statusCode).toBe(403);
    expect((await editor.get('/admin/import-export')).statusCode).toBe(403);
  });
});

describe('import', () => {
  it('rebuilds the site in an empty install', async () => {
    const source = await sourceSite();
    const zip = (await source.owner.get('/admin/export.zip')).rawPayload;

    const target = await newApp();
    const { client, response } = await importInto(target, zip);
    expect(response.statusCode).toBe(200);
    expect(response.body).toContain('Import finished');
    expect(response.body).toContain('2 spaces, 5 pages and 2 images were added.');

    const reader = new TestClient(target.app);
    const start = await reader.get('/guides/getting-started');
    expect(start.statusCode).toBe(200);
    expect(start.body).toContain('Welcome aboard.');
    expect(start.body).toContain(`src="/media/${source.image.filename}"`);
    // The video's thumbnail is found again among the imported images.
    expect(start.body).toContain(`src="/media/${source.thumb.filename}"`);
    expect((await reader.get(`/media/${source.image.filename}`)).statusCode).toBe(200);
    expect((await reader.get('/tags/linux')).body).toContain('Getting started');

    // Readers see the published version; the unpublished edits are the draft.
    const install = await reader.get('/guides/getting-started/installing');
    expect(install.body).toContain('Run the installer.');
    expect(install.body).not.toContain('Not ready yet.');
    const rows = target.db
      .prepare(
        'SELECT slug, status, publish_at AS publishAt, published_at AS publishedAt, draft_updated_at AS draftAt, draft_json AS draft FROM pages',
      )
      .all() as {
      slug: string;
      status: string;
      publishAt: number | null;
      publishedAt: number | null;
      draftAt: number;
      draft: string;
    }[];
    const row = (slug: string) => rows.find((r) => r.slug === slug);
    expect(row('installing')?.draft).toContain('Not ready yet.');
    expect(row('installing')?.draftAt).toBeGreaterThan(row('installing')?.publishedAt ?? 0);
    // Dates are kept, and an unchanged page doesn't look edited.
    expect(row('getting-started')?.publishedAt).toBe(source.publishedAt);
    expect(row('getting-started')?.draftAt).toBe(source.publishedAt);
    expect(row('drafty')?.status).toBe('draft');

    expect((await reader.get('/guides/drafty')).statusCode).toBe(404);
    expect((await reader.get('/guides/later')).statusCode).toBe(404);
    expect((await reader.get('/team/secret')).statusCode).toBe(404);
    const moved = await reader.get('/guides/getting-started/install');
    expect(moved.statusCode).toBe(301);
    expect(moved.headers.location).toBe('/guides/getting-started/installing');

    const home = await reader.get('/');
    expect(home.body).toContain('Linux Notes');
    expect(home.body).toContain('Made with care');
    expect((await reader.get('/robots.txt')).body).toContain('Disallow: /');

    target.clock.advance(2 * DAY);
    expect((await reader.get('/guides/later')).statusCode).toBe(200);

    // The site isn't empty any more: a second import is refused.
    const again = await client.get('/admin/import-export');
    expect(again.body).toContain('data-not-empty');
    await client.get('/admin/import-export');
    const second = await client.upload(
      '/admin/import',
      [{ name: 'site.zip', data: zip, field: 'file', type: 'application/zip' }],
      { csrf: 'field' },
    );
    expect(second.statusCode).toBe(400);
    expect(second.body).toContain('Import works only on an empty site');
  });

  it('refuses files that are not docsite exports, and changes nothing', async () => {
    const t = await newApp();
    const site = (extra: Record<string, unknown>) =>
      JSON.stringify({
        format: 1,
        app: 'docsite',
        version: '1.0.0',
        exportedAt: '2026-01-01T00:00:00Z',
        spaces: [],
        ...extra,
      });
    const page = (file: string, extra: Record<string, unknown> = {}) => ({
      file,
      slug: 'p',
      status: 'published',
      ...extra,
    });
    const cases: [string, Buffer, string][] = [
      ['garbage', Buffer.from('not a zip at all'), 'isn&#39;t a .zip'],
      ['no site.json', await zipOf({ 'hello.txt': 'hi' }), 'has no site.json'],
      ['newer', await zipOf({ 'site.json': site({ format: 2 }) }), 'newer version of docsite'],
      ['bad json', await zipOf({ 'site.json': '{oops' }), 'site.json in this .zip can'],
      [
        'missing page',
        await zipOf({
          'site.json': site({
            spaces: [
              { slug: 'a', title: 'A', visibility: 'public', pages: [page('pages/a/p.md')] },
            ],
          }),
        }),
        'The .zip is missing pages/a/p.md.',
      ],
      [
        'escaping path',
        await zipOf({
          'site.json': site({
            spaces: [
              { slug: 'a', title: 'A', visibility: 'public', pages: [page('pages/../../x.md')] },
            ],
          }),
        }),
        'site.json in this .zip can',
      ],
      [
        'reserved space',
        await zipOf({
          'site.json': site({ spaces: [{ slug: 'admin', title: 'A', visibility: 'public' }] }),
        }),
        'one docsite keeps for itself',
      ],
      [
        'not an image',
        await zipOf({
          'site.json': site({ media: [{ file: 'media/0123456789abcdef01234567.png' }] }),
          'media/0123456789abcdef01234567.png': '<svg onload="alert(1)"></svg>',
        }),
        'isn&#39;t an image docsite can use',
      ],
    ];
    for (const [label, zip, message] of cases) {
      const client = new TestClient(t.app);
      if (label === 'garbage') {
        await createUser(t.db, { email: 'o@example.com', password: OWNER_PASSWORD, role: 'owner' });
      }
      await client.login('o@example.com', OWNER_PASSWORD);
      await client.get('/admin/import-export');
      const response = await client.upload(
        '/admin/import',
        [{ name: 'site.zip', data: zip, field: 'file' }],
        { csrf: 'field' },
      );
      expect(response.statusCode, label).toBe(400);
      expect(response.body, label).toContain(message);
    }
    const counts = t.db
      .prepare(
        'SELECT (SELECT COUNT(*) FROM spaces) AS spaces, (SELECT COUNT(*) FROM media) AS media',
      )
      .get();
    expect(counts).toEqual({ spaces: 0, media: 0 });
  });

  it('removes the images again when a later step fails', async () => {
    const t = await newApp();
    const image = await png(30);
    const zip = await zipOf({
      'site.json': JSON.stringify({
        format: 1,
        app: 'docsite',
        version: '1.0.0',
        exportedAt: '2026-01-01T00:00:00Z',
        settings: { 'site.name': 'Should not stick' },
        media: [{ file: 'media/0123456789abcdef01234567.png' }],
        spaces: [
          {
            slug: 'a',
            title: 'A',
            visibility: 'public',
            pages: [
              // Too far ahead to schedule: fails inside the transaction.
              {
                file: 'pages/a/p.md',
                slug: 'p',
                status: 'scheduled',
                publishAt: '2099-01-01T00:00:00Z',
              },
            ],
          },
        ],
      }),
      'media/0123456789abcdef01234567.png': image,
      'pages/a/p.md': '# P\n\nHello',
    });
    const { response } = await importInto(t, zip);
    expect(response.statusCode).toBe(400);
    expect(
      t.db
        .prepare(
          'SELECT (SELECT COUNT(*) FROM spaces) AS spaces, (SELECT COUNT(*) FROM media) AS media',
        )
        .get(),
    ).toEqual({ spaces: 0, media: 0 });
    const reader = new TestClient(t.app);
    expect((await reader.get('/media/0123456789abcdef01234567.png')).statusCode).toBe(404);
    expect((await reader.get('/')).body).not.toContain('Should not stick');
  });
});
