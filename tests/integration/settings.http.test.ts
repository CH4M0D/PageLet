/**
 * The Settings screen over HTTP: each section saves on its own, takes effect
 * on the public site, and email can be set up and tested.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApp, createUser, type TestApp } from '../helpers/app.js';
import { TestClient } from '../helpers/client.js';

const PASSWORD = 'correct horse battery';

let t: TestApp;
let browser: TestClient;

beforeEach(async () => {
  t = await createTestApp();
  await createUser(t.db, {
    email: 'admin@example.com',
    password: PASSWORD,
    role: 'admin',
    name: 'Ada',
  });
  browser = new TestClient(t.app);
  await browser.login('admin@example.com', PASSWORD);
  await browser.get('/admin/settings');
});
afterEach(async () => {
  await t.app.close();
});

const smtpForm = {
  host: 'smtp.example.com',
  port: '587',
  security: 'starttls',
  username: 'docs@example.com',
  password: 'app-password-123',
  fromAddress: 'Docs@Example.com',
  fromName: '',
};

describe('settings', () => {
  it('is for owners and admins only', async () => {
    await createUser(t.db, { email: 'ed@example.com', password: PASSWORD, role: 'editor' });
    const editor = new TestClient(t.app);
    await editor.login('ed@example.com', PASSWORD);
    expect((await editor.get('/admin/settings')).statusCode).toBe(403);
    await editor.get('/admin');
    expect((await editor.post('/admin/settings/search', { hide: 'on' })).statusCode).toBe(403);
    expect((await browser.get('/admin')).body).toContain('href="/admin/settings"');
  });

  it('saves the general details, used across the site', async () => {
    const saved = await browser.post('/admin/settings/general', {
      name: 'Field Notes',
      description: 'Things I learned',
      language: 'en',
      timeZone: 'Pacific/Auckland',
    });
    expect(saved.statusCode).toBe(303);
    expect(saved.headers.location).toBe('/admin/settings#general');
    const page = await browser.get('/admin/settings');
    expect(page.body).toContain('Saved');
    expect(page.body).toContain('<option value="Pacific/Auckland" selected>');
    expect((await new TestClient(t.app).get('/')).body).toContain('<h1>Field Notes</h1>');
  });

  it('dates public pages in the site time zone', async () => {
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
    // Published at noon UTC on 15 January: already the 16th in Kiritimati (UTC+14).
    expect((await new TestClient(t.app).get('/guides/intro')).body).toContain('Jan 15, 2026');
    await browser.get('/admin/settings');
    await browser.post('/admin/settings/general', {
      name: 'PageLet',
      description: '',
      language: 'en',
      timeZone: 'Pacific/Kiritimati',
    });
    expect((await new TestClient(t.app).get('/guides/intro')).body).toContain('Jan 16, 2026');
  });

  it('shows problems next to the fields and keeps what was typed', async () => {
    const response = await browser.post('/admin/settings/general', {
      name: '',
      description: 'Kept',
      language: 'en',
      timeZone: 'Mars/Olympus',
    });
    expect(response.statusCode).toBe(400);
    expect(response.body).toContain('Fill in this field');
    expect(response.body).toContain('Choose one of the options');
    expect(response.body).toContain('value="Kept"');
  });

  it('hides the site from search engines', async () => {
    await browser.post('/admin/settings/search', { hide: 'on' });
    const robots = await new TestClient(t.app).get('/robots.txt');
    expect(robots.body).toContain('Disallow: /');
    await browser.get('/admin/settings');
    await browser.post('/admin/settings/search', {});
    expect((await new TestClient(t.app).get('/robots.txt')).body).not.toContain('Disallow: /\n');
  });

  it('changes the upload limit within bounds', async () => {
    const tooBig = await browser.post('/admin/settings/uploads', { maxUploadMb: '500' });
    expect(tooBig.statusCode).toBe(400);
    expect(tooBig.body).toContain('Use 50 or less');
    await browser.post('/admin/settings/uploads', { maxUploadMb: '2' });
    expect((await browser.get('/admin/settings')).body).toContain('value="2"');
  });

  it('shows the privacy note (statistics are on by default)', async () => {
    expect((await browser.get('/admin/settings')).body).toContain(
      'counts visitors on its own server',
    );
  });
});

describe('email settings', () => {
  it('saves the server with the password encrypted, and sends a test', async () => {
    const saved = await browser.post('/admin/settings/email', smtpForm);
    expect(saved.statusCode).toBe(303);
    const stored = t.db.prepare("SELECT value FROM settings WHERE key = 'smtp'").get() as {
      value: string;
    };
    expect(stored.value).not.toContain('app-password-123');
    expect(JSON.parse(stored.value)).toMatchObject({ fromAddress: 'docs@example.com' });

    const page = await browser.get('/admin/settings');
    expect(page.body).toContain('Email is on');
    expect(page.body).toContain('A password is saved');
    // Never sent back to the browser.
    expect(page.body).not.toContain('app-password-123');

    const test = await browser.post('/admin/settings/email/test');
    expect(test.statusCode).toBe(200);
    expect(test.body).toContain('Test email sent to admin@example.com');
    expect(t.outbox[0]).toMatchObject({
      to: 'admin@example.com',
      subject: 'Test email from PageLet',
      from: { name: 'PageLet', address: 'docs@example.com' },
    });
  });

  it('keeps the saved password when the field is left empty', async () => {
    await browser.post('/admin/settings/email', smtpForm);
    await browser.get('/admin/settings');
    await browser.post('/admin/settings/email', { ...smtpForm, password: '', fromName: 'Docs' });
    const page = await browser.get('/admin/settings');
    expect(page.body).toContain('A password is saved');
    expect(page.body).toContain('value="Docs"');
  });

  it('says what the mail server answered when the test fails', async () => {
    await browser.post('/admin/settings/email', smtpForm);
    await browser.get('/admin/settings');
    t.failMail.message = 'Invalid login: 535 5.7.8 Username and Password not accepted';
    const test = await browser.post('/admin/settings/email/test');
    expect(test.body).toContain('The test email wasn&#39;t sent');
    expect(test.body).toContain('535 5.7.8');
  });

  it('checks the server name and can be turned off', async () => {
    const bad = await browser.post('/admin/settings/email', {
      ...smtpForm,
      host: 'https://smtp.example.com',
    });
    expect(bad.statusCode).toBe(400);
    expect(bad.body).toContain('without http://');

    await browser.post('/admin/settings/email', smtpForm);
    await browser.get('/admin/settings');
    await browser.post('/admin/settings/email/remove');
    const page = await browser.get('/admin/settings');
    expect(page.body).toContain('Email turned off');
    expect(page.body).not.toContain('Email is on');
  });
});
