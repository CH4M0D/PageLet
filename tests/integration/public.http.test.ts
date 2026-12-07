/**
 * The public site's Phase 5 extras through HTTP: search, tags, the files for
 * search engines and feed readers, page metadata and the friendly 404.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createTestApp, createUser, TEST_ORIGIN, type TestApp } from '../helpers/app.js';
import { TestClient } from '../helpers/client.js';

const PASSWORD = 'correct horse battery';

let t: TestApp;

afterEach(async () => {
  await t.app.close();
});

async function ownerClient(): Promise<TestClient> {
  await createUser(t.db, { email: 'owner@example.com', password: PASSWORD, role: 'owner' });
  const browser = new TestClient(t.app);
  await browser.login('owner@example.com', PASSWORD);
  return browser;
}

async function createSpace(
  browser: TestClient,
  title: string,
  visibility: 'public' | 'private' = 'public',
): Promise<number> {
  await browser.get('/admin/spaces/new');
  const response = await browser.post('/admin/spaces', {
    title,
    slug: '',
    description: '',
    icon: '',
    visibility,
  });
  return Number(/\/admin\/spaces\/(\d+)\/pages/.exec(response.headers.location ?? '')?.[1]);
}

async function createPage(
  browser: TestClient,
  spaceId: number,
  title: string,
  options: { publish?: boolean; description?: string; tags?: string } = {},
): Promise<number> {
  await browser.get(`/admin/spaces/${spaceId}/pages`);
  const response = await browser.post(`/admin/spaces/${spaceId}/pages`, { title, parentId: '' });
  const id = Number(/\/admin\/pages\/(\d+)/.exec(response.headers.location ?? '')?.[1]);
  if (options.description !== undefined || options.tags !== undefined) {
    await browser.get(`/admin/pages/${id}`);
    const saved = await browser.post(`/admin/pages/${id}`, {
      title,
      slug: title.toLowerCase().replaceAll(' ', '-'),
      description: options.description ?? '',
      tags: options.tags ?? '',
    });
    expect(saved.statusCode).toBe(303);
  }
  if (options.publish ?? true) {
    await browser.get(`/admin/pages/${id}`);
    expect((await browser.post(`/admin/pages/${id}/publish`)).statusCode).toBe(303);
  }
  return id;
}

/** A small site: one public space with a published page, a draft and a private space. */
async function smallSite(settings?: Record<string, unknown>) {
  t = await createTestApp(settings ? { settings } : {});
  const owner = await ownerClient();
  const guides = await createSpace(owner, 'Guides');
  const team = await createSpace(owner, 'Team', 'private');
  await createPage(owner, guides, 'Linux permissions', {
    description: 'Who can read & write',
    tags: 'Linux, Security',
  });
  await createPage(owner, guides, 'Draft notes', { publish: false, tags: 'linux' });
  await createPage(owner, team, 'Team handbook', { tags: 'linux' });
  return { owner, anonymous: new TestClient(t.app) };
}

describe('search', () => {
  it('shows results on the /search page, escaping the query', async () => {
    const { anonymous } = await smallSite();
    const page = await anonymous.get('/search?q=permissions');
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('href="/guides/linux-permissions"');
    expect(page.body).toContain('<meta name="robots" content="noindex">');
    expect(page.body).not.toContain('rel="canonical"');

    const odd = await anonymous.get(`/search?q=${encodeURIComponent('<script>x')}`);
    expect(odd.statusCode).toBe(200);
    expect(odd.body).not.toContain('<script>x');
  });

  it('answers the Ctrl+K box with JSON, for what the reader may see', async () => {
    const { owner, anonymous } = await smallSite();
    const response = await anonymous.get('/api/search?q=handbook');
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ results: [] });

    const member = await owner.get('/api/search?q=handbook');
    const body = member.json<{ results: { title: string; href: string }[] }>();
    expect(body.results.map((r) => r.href)).toEqual(['/team/team-handbook']);
    expect(member.headers['cache-control']).toBe('private, no-store');
  });
});

describe('tags', () => {
  it('saves tags from page settings and shows them on the page', async () => {
    const { owner, anonymous } = await smallSite();
    const page = await anonymous.get('/guides/linux-permissions');
    expect(page.body).toContain('href="/tags/linux"');
    expect(page.body).toContain('href="/tags/security"');

    const settings = await owner.get('/admin/pages/1');
    expect(settings.body).toContain('value="Linux, Security"');
  });

  it('lists the pages a reader may see under a tag', async () => {
    const { owner, anonymous } = await smallSite();
    const tag = await anonymous.get('/tags/linux');
    expect(tag.statusCode).toBe(200);
    expect(tag.body).toContain('Linux permissions');
    expect(tag.body).not.toContain('Draft notes');
    expect(tag.body).not.toContain('Team handbook');
    expect((await owner.get('/tags/linux')).body).toContain('Team handbook');
    expect((await anonymous.get('/tags/nothing')).statusCode).toBe(404);
  });
});

describe('files for search engines and feed readers', () => {
  it('serves robots.txt pointing at the sitemap', async () => {
    const { anonymous } = await smallSite();
    const robots = await anonymous.get('/robots.txt');
    expect(robots.statusCode).toBe(200);
    expect(robots.body).toContain('Disallow: /admin');
    expect(robots.body).toContain(`Sitemap: ${TEST_ORIGIN}/sitemap.xml`);
  });

  it('lists only public, published pages in the sitemap', async () => {
    const { owner } = await smallSite();
    // Even for a signed-in browser: the sitemap is the same for everyone.
    const sitemap = await owner.get('/sitemap.xml');
    expect(sitemap.statusCode).toBe(200);
    expect(sitemap.headers['content-type']).toContain('application/xml');
    expect(sitemap.body).toContain(`<loc>${TEST_ORIGIN}/guides/linux-permissions</loc>`);
    expect(sitemap.body).toContain(`<loc>${TEST_ORIGIN}/guides</loc>`);
    expect(sitemap.body).not.toContain('team');
    expect(sitemap.body).not.toContain('draft-notes');
  });

  it('publishes an RSS feed of public pages', async () => {
    const { owner } = await smallSite();
    const feed = await owner.get('/feed.xml');
    expect(feed.statusCode).toBe(200);
    expect(feed.headers['content-type']).toContain('application/rss+xml');
    expect(feed.body).toContain('<title>Linux permissions</title>');
    expect(feed.body).toContain('<description>Who can read &amp; write</description>');
    expect(feed.body).not.toContain('Team handbook');
    expect(feed.body).not.toContain('Draft notes');
  });

  it('keeps a hidden site out of search engines', async () => {
    const { anonymous } = await smallSite({ 'seo.hide': true });
    expect((await anonymous.get('/robots.txt')).body).toContain('Disallow: /\n');
    expect((await anonymous.get('/sitemap.xml')).statusCode).toBe(404);
    const page = await anonymous.get('/guides/linux-permissions');
    expect(page.headers['x-robots-tag']).toBe('noindex');
    expect(page.body).toContain('<meta name="robots" content="noindex">');
  });

  it('lets search engines index the site by default', async () => {
    const { anonymous } = await smallSite();
    const page = await anonymous.get('/guides/linux-permissions');
    expect(page.headers['x-robots-tag']).toBeUndefined();
    expect(page.body).not.toContain('name="robots"');
  });
});

describe('page metadata and footer', () => {
  it('gives pages a canonical address and Open Graph tags', async () => {
    const { anonymous } = await smallSite();
    const page = await anonymous.get('/guides/linux-permissions');
    expect(page.body).toContain(
      `<link rel="canonical" href="${TEST_ORIGIN}/guides/linux-permissions">`,
    );
    expect(page.body).toContain('<meta property="og:title" content="Linux permissions">');
    expect(page.body).toContain('<meta property="og:type" content="article">');
    expect(page.body).toContain('content="Who can read &amp; write"');
    expect(page.body).toContain('href="/feed.xml"');
  });

  it('shows the powered-by line unless turned off', async () => {
    const shown = await smallSite();
    expect((await shown.anonymous.get('/')).body).toContain('Powered by docsite');
    await t.app.close();
    const hidden = await smallSite({ 'site.poweredBy': false });
    expect((await hidden.anonymous.get('/')).body).not.toContain('Powered by');
  });
});

describe('page not found', () => {
  it('offers readers a search box', async () => {
    const { anonymous } = await smallSite();
    const missing = await anonymous.get('/guides/nope');
    expect(missing.statusCode).toBe(404);
    expect(missing.body).toContain('action="/search"');
  });

  it("doesn't offer public search inside the admin", async () => {
    const { owner } = await smallSite();
    const missing = await owner.get('/admin/nope');
    expect(missing.statusCode).toBe(404);
    expect(missing.body).not.toContain('action="/search"');
  });
});
