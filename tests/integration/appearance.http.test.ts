/**
 * The Appearance screen over HTTP: saving a look, the files it produces,
 * logo and favicon uploads, and the live preview.
 */
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, createUser, type TestApp } from '../helpers/app.js';
import { TestClient } from '../helpers/client.js';

const PASSWORD = 'correct horse battery';

let t: TestApp;
let browser: TestClient;

const look = (overrides: Record<string, string> = {}): Record<string, string> => ({
  siteName: 'PageLet',
  accent: '#0f6e74',
  customAccent: '#0f6e74',
  theme: 'system',
  fonts: 'hyperlegible',
  home: 'overview',
  showName: 'on',
  footerText: '',
  poweredBy: 'on',
  customCss: '',
  ...overrides,
});

const png = (width: number, height: number) =>
  sharp({
    create: { width, height, channels: 4, background: { r: 15, g: 110, b: 116, alpha: 1 } },
  })
    .png()
    .toBuffer();

async function publishPage(): Promise<void> {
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
  const id = /(\d+)/.exec(created.headers.location ?? '')?.[1] ?? '';
  await browser.get(`/admin/pages/${id}/edit`);
  await browser.postJson(`/admin/api/pages/${id}/publish`, {});
}

beforeEach(async () => {
  t = await createTestApp();
  await createUser(t.db, { email: 'admin@example.com', password: PASSWORD, role: 'admin' });
  browser = new TestClient(t.app);
  await browser.login('admin@example.com', PASSWORD);
  await browser.get('/admin/appearance');
});
afterEach(async () => {
  await t.app.close();
});

describe('the Appearance screen', () => {
  it('is for owners and admins only', async () => {
    await createUser(t.db, { email: 'ed@example.com', password: PASSWORD, role: 'editor' });
    const editor = new TestClient(t.app);
    await editor.login('ed@example.com', PASSWORD);
    expect((await editor.get('/admin/appearance')).statusCode).toBe(403);
    expect((await editor.get('/admin/appearance/preview')).statusCode).toBe(403);
    const page = await browser.get('/admin/appearance');
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('href="/admin/appearance"');
  });

  it('saves a look that the public site uses', async () => {
    const saved = await browser.post(
      '/admin/appearance',
      look({
        siteName: 'Field Notes',
        accent: 'custom',
        customAccent: '#B4235A',
        theme: 'dark',
        fonts: 'plex',
        footerText: '© 2026 Ada',
        linkLabel0: 'GitHub',
        linkUrl0: 'https://github.com/example',
        linkLabel1: 'Email',
        linkUrl1: 'mailto:ada@example.com',
        customCss: '.site-header { border-width: 3px; }',
      }),
    );
    expect(saved.statusCode).toBe(303);
    expect((await browser.get('/admin/appearance')).body).toContain('Appearance saved');

    const home = await new TestClient(t.app).get('/');
    expect(home.body).toContain('<html lang="en" data-theme="dark"');
    // Unhashed without a client build, hashed with one.
    expect(home.body).toMatch(/href="\/assets\/(fonts-plex|plex-\w+)\.css"/);
    expect(home.body).toContain('<span>Field Notes</span>');
    expect(home.body).toContain('<p class="site-footer__text">© 2026 Ada</p>');
    expect(home.body).toContain('<a href="https://github.com/example" rel="noopener">GitHub</a>');
    expect(home.body).toContain('<a href="mailto:ada@example.com">Email</a>');
    expect(home.body).toContain('Powered by PageLet');

    const themeUrl = /href="(\/theme\.css\?v=[^"]+)"/.exec(home.body)?.[1] ?? '';
    const theme = await new TestClient(t.app).get(themeUrl);
    expect(theme.body).toContain('#b4235a');
    expect(theme.headers['cache-control']).toContain('immutable');

    const customUrl = /href="(\/custom\.css\?v=[^"]+)"/.exec(home.body)?.[1] ?? '';
    expect((await new TestClient(t.app).get(customUrl)).body).toBe(
      '.site-header { border-width: 3px; }',
    );
    // Custom CSS never reaches the admin, so a mistake can't break it.
    expect((await browser.get('/admin')).body).not.toContain('/custom.css');
  });

  it('refuses unsafe footer links and keeps the form', async () => {
    const response = await browser.post(
      '/admin/appearance',
      look({ footerText: 'Kept', linkLabel0: 'Bad', linkUrl0: 'javascript:alert(1)' }),
    );
    expect(response.statusCode).toBe(400);
    expect(response.body).toContain('The address for &quot;Bad&quot; doesn&#39;t work');
    expect(response.body).toContain('Kept');
    expect((await new TestClient(t.app).get('/')).body).not.toContain('Kept');

    const half = await browser.post('/admin/appearance', look({ linkLabel2: 'No address' }));
    expect(half.statusCode).toBe(400);
    expect(half.body).toContain('Fill in this field');
  });

  it('lays out the home page as chosen', async () => {
    await publishPage();
    expect((await new TestClient(t.app).get('/')).body).toContain('id="latest-title"');
    await browser.get('/admin/appearance');
    await browser.post('/admin/appearance', look({ home: 'spaces' }));
    expect((await new TestClient(t.app).get('/')).body).not.toContain('id="latest-title"');
    await browser.get('/admin/appearance');
    await browser.post('/admin/appearance', look({ home: 'latest' }));
    const home = (await new TestClient(t.app).get('/')).body;
    expect(home.indexOf('id="latest-title"')).toBeLessThan(home.indexOf('id="browse-title"'));
  });
});

describe('logo and favicon', () => {
  it('uploads a logo, shows it everywhere, and removes it', async () => {
    const response = await browser.upload('/admin/appearance/logo', [
      { name: 'logo.png', data: await png(800, 200), field: 'file' },
    ]);
    expect(response.statusCode).toBe(303);
    const home = await new TestClient(t.app).get('/');
    const src = /<img class="logo logo--image" src="([^"]+)" width="(\d+)" height="(\d+)"/.exec(
      home.body,
    );
    expect(src?.[1]).toMatch(/^\/media\/brand\/logo-[a-f0-9]{16}\.png$/);
    // Scaled to at most 96 px tall, shown at half size for sharp high-density screens.
    expect([src?.[2], src?.[3]]).toEqual(['192', '48']);
    const file = await new TestClient(t.app).get(src?.[1] ?? '');
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('image/png');
    expect(file.headers['cache-control']).toContain('immutable');
    expect((await browser.get('/admin')).body).toContain('logo--image');
    // The checklist step is done.
    expect((await browser.get('/admin')).body).toMatch(/checklist__item--done[^]*Add your logo/);

    await browser.get('/admin/appearance');
    await browser.post('/admin/appearance/logo/remove');
    expect((await new TestClient(t.app).get(src?.[1] ?? '')).statusCode).toBe(404);
    expect((await new TestClient(t.app).get('/')).body).not.toContain('logo--image');
  });

  it('can hide the name beside a logo, which then carries the name', async () => {
    await browser.upload('/admin/appearance/logo', [
      { name: 'logo.png', data: await png(300, 80), field: 'file' },
    ]);
    await browser.get('/admin/appearance');
    const fields = look();
    delete fields.showName;
    await browser.post('/admin/appearance', fields);
    const home = (await new TestClient(t.app).get('/')).body;
    expect(home).toMatch(/class="logo logo--image"[^>]+alt="PageLet"/);
    expect(home).not.toContain('<span>PageLet</span>');
  });

  it('refuses files that are not images', async () => {
    const response = await browser.upload('/admin/appearance/logo', [
      {
        name: 'logo.svg',
        data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
        field: 'file',
      },
    ]);
    expect(response.statusCode).toBe(400);
    expect(response.body).toContain('isn&#39;t an image we can use');
  });

  it('makes two favicon sizes and answers /favicon.ico', async () => {
    expect((await new TestClient(t.app).get('/favicon.ico')).statusCode).toBe(404);
    await browser.upload('/admin/appearance/favicon', [
      { name: 'icon.png', data: await png(512, 300), field: 'file' },
    ]);
    const home = (await new TestClient(t.app).get('/')).body;
    const small = /<link rel="icon" type="image\/png" sizes="32x32" href="([^"]+)">/.exec(
      home,
    )?.[1];
    const large = /<link rel="apple-touch-icon" href="([^"]+)">/.exec(home)?.[1];
    expect(small).toMatch(/favicon-32-/);
    const sizes = await Promise.all(
      [small, large].map(async (url) => {
        const file = await new TestClient(t.app).get(url ?? '');
        return sharp(file.rawPayload).metadata();
      }),
    );
    expect(sizes.map((m) => [m.width, m.height])).toEqual([
      [32, 32],
      [180, 180],
    ]);
    const ico = await new TestClient(t.app).get('/favicon.ico');
    expect(ico.statusCode).toBe(302);
    expect(ico.headers.location).toBe(small);
  });
});

describe('live preview', () => {
  const preview = (body: Record<string, string>) =>
    browser.postJson('/admin/api/appearance/preview', body);

  it('draws the public site with the unsaved look, for this session only', async () => {
    const response = await preview(
      look({ siteName: 'Draft Name', fonts: 'classic', accent: 'custom', customAccent: '#ffee00' }),
    );
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true, adjusted: true });

    const page = await browser.get('/admin/appearance/preview?view=home&scheme=dark');
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Draft Name');
    expect(page.body).toContain('data-theme="dark"');
    expect(page.body).toMatch(/href="\/assets\/(fonts-classic|classic-\w+)\.css"/);
    expect(page.body).toContain('<meta name="robots" content="noindex">');
    expect(page.headers['content-security-policy']).toContain("frame-ancestors 'self'");
    expect(page.headers['x-frame-options']).toBe('SAMEORIGIN');
    // As a visitor sees it: no admin link.
    expect(page.body).not.toContain('class="site-header__admin"');

    const css = await browser.get('/admin/appearance/preview.css');
    expect(css.body).toContain('--c-accent');
    expect(css.headers['cache-control']).toBe('no-store');

    // Nothing was saved.
    expect((await new TestClient(t.app).get('/')).body).not.toContain('Draft Name');
    const other = new TestClient(t.app);
    await other.login('admin@example.com', PASSWORD);
    expect((await other.get('/admin/appearance/preview')).body).not.toContain('Draft Name');
    // Other admin pages still can't be framed.
    expect((await browser.get('/admin/appearance')).headers['content-security-policy']).toContain(
      "frame-ancestors 'none'",
    );
  });

  it('shows a real page when asked, and refuses an invalid draft', async () => {
    await publishPage();
    await browser.get('/admin/appearance');
    const page = await browser.get('/admin/appearance/preview?view=page');
    expect(page.body).toContain('<h1>Intro</h1>');

    const bad = await preview(look({ accent: 'custom', customAccent: 'teal' }));
    expect(bad.statusCode).toBe(400);
    expect(bad.json<{ errors: Record<string, string> }>().errors.accent).toContain('Pick a colour');
  });

  it('needs the CSRF token', async () => {
    const response = await browser.postJson('/admin/api/appearance/preview', look(), {
      csrf: null,
    });
    expect(response.statusCode).toBe(403);
  });
});

describe('the powered-by line', () => {
  it('can be turned off, and the form remembers it', async () => {
    const fields = look();
    delete fields.poweredBy;
    expect((await browser.post('/admin/appearance', fields)).statusCode).toBe(303);
    expect((await new TestClient(t.app).get('/')).body).not.toContain('Powered by PageLet');
    expect((await browser.get('/admin/appearance')).body).toMatch(/name="poweredBy"(?! checked)>/);

    await browser.post('/admin/appearance', look());
    expect((await new TestClient(t.app).get('/')).body).toContain('Powered by PageLet');
    expect((await browser.get('/admin/appearance')).body).toContain('name="poweredBy" checked');
  });
});
