import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, TEST_SETUP_TOKEN, type TestApp } from '../helpers/app.js';
import { TestClient } from '../helpers/client.js';

let t: TestApp;
let browser: TestClient;

beforeEach(async () => {
  t = await createTestApp({ setupComplete: false });
  browser = new TestClient(t.app);
});
afterEach(async () => {
  await t.app.close();
});

const welcome = { siteName: 'Night Notes', siteDescription: 'Writeups and guides', language: 'en' };
const account = {
  name: 'Ada',
  email: 'Ada@Example.com',
  password: 'correct horse battery',
  confirm: 'correct horse battery',
};

async function openWizard(): Promise<void> {
  const response = await browser.get(`/setup?token=${TEST_SETUP_TOKEN}`);
  expect(response.statusCode).toBe(303);
  expect(response.headers.location).toBe('/setup/welcome');
}

async function runWizard(starter = 'empty'): Promise<void> {
  await openWizard();
  await browser.get('/setup/welcome');
  expect((await browser.post('/setup/welcome', welcome)).headers.location).toBe('/setup/account');
  await browser.get('/setup/account');
  expect((await browser.post('/setup/account', account)).headers.location).toBe('/setup/content');
  await browser.get('/setup/content');
  expect((await browser.post('/setup/content', { starter })).headers.location).toBe('/setup/look');
  await browser.get('/setup/look');
  const done = await browser.post('/setup/look', {
    accent: 'custom',
    customAccent: '#FFD400',
    theme: 'dark',
  });
  expect(done.statusCode).toBe(303);
  expect(done.headers.location).toBe('/admin/welcome');
}

describe('before setup', () => {
  it('sends every page to /setup, but keeps health checks and assets reachable', async () => {
    const home = await browser.get('/');
    expect(home.statusCode).toBe(303);
    expect(home.headers.location).toBe('/setup');
    expect((await browser.get('/admin')).headers.location).toBe('/setup');
    expect((await t.app.inject({ url: '/healthz' })).statusCode).toBe(200);
    expect((await t.app.inject({ url: '/theme.css' })).statusCode).toBe(200);
  });

  it('answers API calls with 503 JSON instead of a redirect', async () => {
    const response = await t.app.inject({ url: '/api/anything' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toMatchObject({ error: { code: 'UNAVAILABLE' } });
  });

  it('shows a locked page without the token, and refuses a wrong token', async () => {
    const locked = await browser.get('/setup');
    expect(locked.statusCode).toBe(200);
    expect(locked.body).toContain('pagelet setup-link');
    expect(locked.body).not.toContain('name="siteName"');

    const wrong = await browser.get('/setup?token=wrong-token-guess');
    expect(wrong.statusCode).toBe(403);
    expect((await browser.get('/setup/welcome')).headers.location).toBe('/setup');
  });

  it('refuses form posts without the setup cookie', async () => {
    await browser.get('/setup');
    expect((await browser.post('/setup/welcome', welcome)).statusCode).toBe(403);
  });

  it("doesn't let steps be skipped", async () => {
    await openWizard();
    expect((await browser.get('/setup/look')).headers.location).toBe('/setup/welcome');
  });

  it('shows field errors and keeps what was typed (except passwords)', async () => {
    await openWizard();
    await browser.get('/setup/welcome');
    await browser.post('/setup/welcome', welcome);
    await browser.get('/setup/account');
    const response = await browser.post('/setup/account', {
      ...account,
      email: 'not-an-email',
      confirm: 'different',
    });
    expect(response.statusCode).toBe(400);
    expect(response.body).toContain('Enter an email address like name@example.com.');
    expect(response.body).toContain('The two passwords don&#39;t match.');
    expect(response.body).toContain('value="Ada"');
    expect(response.body).not.toContain('correct horse battery');
  });

  it('rejects a short password', async () => {
    await openWizard();
    await browser.get('/setup/welcome');
    await browser.post('/setup/welcome', welcome);
    await browser.get('/setup/account');
    const response = await browser.post('/setup/account', {
      ...account,
      password: 'short',
      confirm: 'short',
    });
    expect(response.statusCode).toBe(400);
    expect(response.body).toContain('Use at least 10 characters.');
  });

  it('requires the CSRF token on wizard forms', async () => {
    await openWizard();
    await browser.get('/setup/welcome');
    expect((await browser.post('/setup/welcome', welcome, { csrf: null })).statusCode).toBe(403);
  });
});

describe('finishing setup', () => {
  it('creates the owner, saves the settings and signs the owner in', async () => {
    await runWizard();

    const owner = t.db
      .prepare('SELECT email, name, role, password_hash FROM users')
      .get() as Record<string, string>;
    expect(owner).toMatchObject({ email: 'ada@example.com', name: 'Ada', role: 'owner' });
    expect(owner.password_hash).toMatch(/^\$argon2id\$/);

    const welcomePage = await browser.get('/admin/welcome');
    expect(welcomePage.statusCode).toBe(200);
    expect(welcomePage.body).toContain('Your site is ready');
    expect(welcomePage.body).toContain('Night Notes');
    expect(welcomePage.body).toContain('data-theme="dark"');

    // The too-light custom colour was darkened to stay readable.
    const css = (await t.app.inject({ url: '/theme.css' })).body;
    expect(css).toMatch(/--c-accent: light-dark\(#[0-9a-f]{6}, #[0-9a-f]{6}\)/);
    expect(css).not.toContain('#ffd400,');
    expect(t.db.prepare("SELECT 1 FROM settings WHERE key = 'setup.draft'").get()).toBeUndefined();
  });

  it('creates no content for an empty site', async () => {
    await runWizard('empty');
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM spaces').get()).toEqual({ n: 0 });
  });

  it('installs the example documentation, published and readable', async () => {
    await runWizard('docs');
    const anonymous = new TestClient(t.app);
    const page = await anonymous.get('/guides/configuration/advanced-options');
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('Advanced options');
    expect(page.body).toContain('callout--danger');
    const tour = await anonymous.get('/guides/writing-pages');
    for (const block of [
      '<ul class="tasks">',
      '<details class="spoiler">',
      '<table>',
      '<blockquote>',
    ]) {
      expect(tour.body).toContain(block);
    }
  });

  it('installs the example tutorials and CTF writeup', async () => {
    await runWizard('tutorials');
    const anonymous = new TestClient(t.app);
    expect((await anonymous.get('/tutorials/linux-basics/file-permissions')).statusCode).toBe(200);
    const writeup = await anonymous.get('/ctf/warmup-hidden-in-plain-sight');
    expect(writeup.statusCode).toBe(200);
    // The flag is in a closed <details>, never visible without a click.
    expect(writeup.body).toMatch(/<details class="spoiler"><summary>Show the flag<\/summary>/);
  });

  it('turns the wizard off for good', async () => {
    await runWizard();
    expect((await browser.get(`/setup?token=${TEST_SETUP_TOKEN}`)).statusCode).toBe(404);
    expect((await browser.get('/setup/welcome')).statusCode).toBe(404);
    expect(
      (await browser.post('/setup/look', { accent: '#0f6e74', theme: 'light' })).statusCode,
    ).toBe(404);
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM users').get()).toEqual({ n: 1 });
  });
});
