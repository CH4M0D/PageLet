import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAuthRepository } from '../../src/modules/auth/auth.repository.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { createUsersRepository } from '../../src/modules/users/users.repository.js';
import { createTestApp, createUser, type TestApp } from '../helpers/app.js';
import { TestClient } from '../helpers/client.js';

const PASSWORD = 'correct horse battery';
let t: TestApp;
let browser: TestClient;

beforeEach(async () => {
  t = await createTestApp();
  await createUser(t.db, {
    email: 'ada@example.com',
    password: PASSWORD,
    role: 'owner',
    name: 'Ada',
  });
  browser = new TestClient(t.app);
});
afterEach(async () => {
  await t.app.close();
});

describe('admin access', () => {
  it('sends signed-out visitors to the sign-in page and back afterwards', async () => {
    const response = await browser.get('/admin/account');
    expect(response.statusCode).toBe(303);
    expect(response.headers.location).toBe('/admin/login?next=%2Fadmin%2Faccount');

    await browser.get('/admin/login?next=%2Fadmin%2Faccount');
    const login = await browser.post('/admin/login', {
      email: 'ada@example.com',
      password: PASSWORD,
      next: '/admin/account',
    });
    expect(login.headers.location).toBe('/admin/account');
  });

  it('never redirects to another site after sign-in', async () => {
    await browser.get('/admin/login');
    const login = await browser.post('/admin/login', {
      email: 'ada@example.com',
      password: PASSWORD,
      next: 'https://evil.example/admin',
    });
    expect(login.headers.location).toBe('/admin');
  });

  it('answers signed-out JSON requests with 401 instead of a redirect', async () => {
    const response = await t.app.inject({ url: '/admin', headers: { accept: 'application/json' } });
    expect(response.statusCode).toBe(401);
    expect(response.json()).toMatchObject({ error: { code: 'UNAUTHORIZED' } });
  });

  it('marks admin pages as private', async () => {
    await browser.login('ada@example.com', PASSWORD);
    const dashboard = await browser.get('/admin');
    expect(dashboard.statusCode).toBe(200);
    expect(dashboard.body).toContain('Welcome back, Ada');
    expect(dashboard.headers['cache-control']).toBe('no-store');
    expect(dashboard.headers['x-robots-tag']).toBe('noindex');
  });
});

describe('signing in', () => {
  it('sets a secure-by-default session cookie', async () => {
    const response = await browser.login('ada@example.com', PASSWORD);
    expect(response.statusCode).toBe(303);
    const cookie = String(response.headers['set-cookie']);
    expect(cookie).toMatch(/docsite_session=[\w-]{40,}/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Max-Age=1209600');
  });

  it('shows a plain-English error for a wrong password', async () => {
    const response = await browser.login('ada@example.com', 'wrong password');
    expect(response.statusCode).toBe(401);
    expect(response.body).toContain('That email and password don&#39;t match.');
    expect(response.body).toContain('value="ada@example.com"');
  });

  it('starts a fresh session on every sign-in and ends the old one', async () => {
    await browser.login('ada@example.com', PASSWORD);
    const first = browser.cookies.get('docsite_session');
    await browser.get('/admin'); // picks up this session's CSRF token
    await browser.post('/admin/login', { email: 'ada@example.com', password: PASSWORD });
    expect(browser.cookies.get('docsite_session')).not.toBe(first);
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM sessions').get()).toEqual({ n: 1 });
  });

  it('limits sign-in attempts per IP address', async () => {
    await browser.get('/admin/login');
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) {
      statuses.push(
        (await browser.post('/admin/login', { email: `x${i}@example.com`, password: 'nope' }))
          .statusCode,
      );
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true);
    expect(statuses[10]).toBe(429);
  });
});

describe('CSRF protection', () => {
  it('rejects forms without the token', async () => {
    await browser.get('/admin/login');
    const response = await browser.post(
      '/admin/login',
      { email: 'ada@example.com', password: PASSWORD },
      { csrf: null },
    );
    expect(response.statusCode).toBe(403);
    expect(response.body).toContain('This form has expired or came from another site.');
  });

  it('rejects forms sent from another website, even with a valid token', async () => {
    await browser.login('ada@example.com', PASSWORD);
    await browser.get('/admin/account');
    const response = await browser.post('/admin/logout', {}, { origin: 'https://evil.example' });
    expect(response.statusCode).toBe(403);
  });

  it('rejects requests with no Origin or Referer at all', async () => {
    await browser.get('/admin/login');
    const response = await browser.post(
      '/admin/login',
      { email: 'a@b.c', password: 'x' },
      { origin: null },
    );
    expect(response.statusCode).toBe(403);
  });

  it('rejects the pre-sign-in token once signed in (tokens are per session)', async () => {
    await browser.get('/admin/login');
    const anonymousToken = browser.cookies.get('docsite_csrf') ?? '';
    await browser.post('/admin/login', { email: 'ada@example.com', password: PASSWORD });
    const response = await browser.post('/admin/logout', {}, { csrf: anonymousToken });
    expect(response.statusCode).toBe(403);
  });
});

describe('signing out', () => {
  it('ends the session on the server, so a copied cookie stops working', async () => {
    await browser.login('ada@example.com', PASSWORD);
    const stolen = browser.cookies.get('docsite_session') ?? '';
    await browser.get('/admin');
    const logout = await browser.post('/admin/logout');
    expect(logout.headers.location).toBe('/admin/login');

    const replay = await t.app.inject({
      url: '/admin',
      headers: { accept: 'text/html', cookie: `docsite_session=${stolen}` },
    });
    expect(replay.statusCode).toBe(303);
    expect((await browser.get('/admin/login')).body).toContain('You&#39;re signed out.');
  });
});

describe('your account', () => {
  beforeEach(async () => {
    await browser.login('ada@example.com', PASSWORD);
    await browser.get('/admin/account');
  });

  it('updates the profile', async () => {
    const response = await browser.post('/admin/account/profile', {
      name: 'Ada L.',
      email: 'ada@example.com',
    });
    expect(response.headers.location).toBe('/admin/account');
    const page = await browser.get('/admin/account');
    expect(page.body).toContain('Profile saved');
    expect(page.body).toContain('value="Ada L."');
  });

  it("won't take an email another account uses", async () => {
    await createUser(t.db, { email: 'bob@example.com', password: PASSWORD });
    const response = await browser.post('/admin/account/profile', {
      name: 'Ada',
      email: 'bob@example.com',
    });
    expect(response.statusCode).toBe(400);
    expect(response.body).toContain('Another account already uses that email.');
  });

  it('changes the password only with the current one', async () => {
    const wrong = await browser.post('/admin/account/password', {
      current: 'not it at all',
      password: 'a new long password',
      confirm: 'a new long password',
    });
    expect(wrong.statusCode).toBe(400);
    expect(wrong.body).toContain('Your current password isn&#39;t right.');

    const ok = await browser.post('/admin/account/password', {
      current: PASSWORD,
      password: 'a new long password',
      confirm: 'a new long password',
    });
    expect(ok.headers.location).toBe('/admin/account');
  });

  it('lists sessions and signs out other devices', async () => {
    const phone = new TestClient(t.app);
    await phone.login('ada@example.com', PASSWORD);

    const page = await browser.get('/admin/account');
    expect(page.body).toContain('This device');
    expect(page.body).toContain('Sign out everywhere else');

    await browser.post('/admin/account/sessions/revoke-others');
    expect((await phone.get('/admin')).statusCode).toBe(303);
    expect((await browser.get('/admin')).statusCode).toBe(200);
  });
});

describe('password reset links', () => {
  it('lets someone choose a new password once', async () => {
    const auth = createAuthService({
      repository: createAuthRepository(t.db),
      users: createUsersRepository(t.db),
      clock: t.clock,
    });
    const token = auth.createPasswordReset('ada@example.com') ?? '';

    const page = await browser.get(`/admin/reset?token=${token}`);
    expect(page.statusCode).toBe(200);
    // same-origin, never no-referrer: that makes browsers send `Origin: null`
    // on the form's POST, which the CSRF check rejects.
    expect(page.headers['referrer-policy']).toBe('same-origin');
    // What a browser sends under no-referrer: refused, so the header above matters.
    const nullOrigin = await browser.post(
      '/admin/reset',
      { token, password: 'a brand new password', confirm: 'a brand new password' },
      { origin: 'null' },
    );
    expect(nullOrigin.statusCode).toBe(403);

    const done = await browser.post('/admin/reset', {
      token,
      password: 'my new password',
      confirm: 'my new password',
    });
    expect(done.headers.location).toBe('/admin/login');
    expect((await browser.login('ada@example.com', 'my new password')).statusCode).toBe(303);

    expect((await browser.get(`/admin/reset?token=${token}`)).body).toContain(
      'This link has expired or was already used.',
    );
  });

  it('explains how to recover when email is not set up', async () => {
    const page = await browser.get('/admin/forgot');
    expect(page.statusCode).toBe(200);
    expect(page.body).toContain('docsite reset-password');
  });
});
