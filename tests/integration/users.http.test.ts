/**
 * The Users screen, accepting invites and emailed password resets, over
 * HTTP. Mail goes to the test outbox (tests/helpers/app.ts).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { createTestApp, createUser, TEST_SMTP, type TestApp } from '../helpers/app.js';
import { TestClient } from '../helpers/client.js';

const PASSWORD = 'correct horse battery';

let t: TestApp;

afterEach(async () => {
  await t.app.close();
});

async function setup(options: { email?: boolean } = {}): Promise<TestClient> {
  t = await createTestApp(options.email ? { settings: { smtp: TEST_SMTP } } : {});
  await createUser(t.db, {
    email: 'owner@example.com',
    password: PASSWORD,
    role: 'owner',
    name: 'Olive',
  });
  const browser = new TestClient(t.app);
  await browser.login('owner@example.com', PASSWORD);
  await browser.get('/admin/users');
  return browser;
}

const linkIn = (body: string): string => {
  const link = /value="(http[^"]+token=[^"]+)"/.exec(body)?.[1];
  if (!link) throw new Error('No link on the page');
  return new URL(link).pathname + new URL(link).search;
};

describe('the Users screen', () => {
  it('is for owners and admins only', async () => {
    t = await createTestApp();
    await createUser(t.db, { email: 'ed@example.com', password: PASSWORD, role: 'editor' });
    const editor = new TestClient(t.app);
    await editor.login('ed@example.com', PASSWORD);
    expect((await editor.get('/admin/users')).statusCode).toBe(403);
    expect((await editor.get('/admin')).body).not.toContain('href="/admin/users"');
  });

  it('makes a copyable invite link without email, which signs the new person in', async () => {
    const browser = await setup();
    const page = await browser.get('/admin/users');
    expect(page.body).toContain('send them yourself');

    const made = await browser.post('/admin/users/invites', { email: '', role: 'editor' });
    expect(made.statusCode).toBe(200);
    expect(made.body).toContain('Invite created');
    expect(made.body).toContain('expires in 7 days');
    expect(made.headers['cache-control']).toBe('no-store');
    const link = linkIn(made.body);
    expect(t.outbox).toHaveLength(0);

    const guest = new TestClient(t.app);
    const form = await guest.get(link);
    expect(form.statusCode).toBe(200);
    expect(form.body).toContain('invited as Editor');
    expect(form.headers['referrer-policy']).toBe('same-origin');
    const token = new URL(`http://x${link}`).searchParams.get('token') ?? '';

    const missingEmail = await guest.post('/admin/invite', {
      token,
      name: 'Grace',
      email: '',
      password: PASSWORD,
      confirm: PASSWORD,
    });
    expect(missingEmail.statusCode).toBe(400);
    expect(missingEmail.body).toContain('Fill in this field');

    const done = await guest.post('/admin/invite', {
      token,
      name: 'Grace',
      email: 'grace@example.com',
      password: PASSWORD,
      confirm: PASSWORD,
    });
    expect(done.statusCode).toBe(303);
    expect(done.headers.location).toBe('/admin');
    const home = await guest.get('/admin');
    expect(home.body).toContain('Your account is ready');
    // Editors don't see the Users section.
    expect(home.body).not.toContain('href="/admin/users"');

    // The link is used up.
    expect((await new TestClient(t.app).get(link)).statusCode).toBe(400);
    const list = await browser.get('/admin/users');
    expect(list.body).toContain('grace@example.com');
    expect(list.body).not.toContain('Invites waiting');
  });

  it('emails the invite when email is set up', async () => {
    const browser = await setup({ email: true });
    const made = await browser.post('/admin/users/invites', {
      email: 'Kim@Example.com',
      role: 'admin',
    });
    expect(made.body).toContain('Invite emailed to kim@example.com');
    expect(t.outbox).toHaveLength(1);
    const mail = t.outbox[0];
    expect(mail?.to).toBe('kim@example.com');
    expect(mail?.from).toEqual({ name: 'PageLet', address: 'docs@example.com' });
    expect(mail?.subject).toBe("You're invited to PageLet");
    expect(mail?.text).toContain('Olive invited you to help with PageLet as Admin.');
    expect(mail?.text).toContain(linkIn(made.body));

    // The invite is tied to the address: no email field to fill in.
    const form = await new TestClient(t.app).get(linkIn(made.body));
    expect(form.body).toContain('kim@example.com');
    expect(form.body).not.toContain('name="email"');
  });

  it('still shows the link when sending fails', async () => {
    const browser = await setup({ email: true });
    t.failMail.message = '535 Authentication failed';
    const made = await browser.post('/admin/users/invites', {
      email: 'kim@example.com',
      role: 'editor',
    });
    expect(made.statusCode).toBe(200);
    expect(made.body).toContain('We couldn&#39;t send the email');
    expect(made.body).toContain('535 Authentication failed');
    expect(linkIn(made.body)).toMatch(/^\/admin\/invite\?token=/);
  });

  it('checks the form and refuses taken addresses', async () => {
    const browser = await setup();
    const bad = await browser.post('/admin/users/invites', { email: 'nope', role: 'editor' });
    expect(bad.statusCode).toBe(400);
    expect(bad.body).toContain('Enter an email address');
    const taken = await browser.post('/admin/users/invites', {
      email: 'owner@example.com',
      role: 'editor',
    });
    expect(taken.statusCode).toBe(409);
    expect(taken.body).toContain('already has an account');
  });

  it('cancels invites, changes roles and removes people', async () => {
    const browser = await setup();
    await browser.post('/admin/users/invites', { email: 'later@example.com', role: 'editor' });
    const list = await browser.get('/admin/users');
    const inviteId = /\/admin\/users\/invites\/(\d+)\/revoke/.exec(list.body)?.[1];
    const revoked = await browser.post(`/admin/users/invites/${inviteId ?? ''}/revoke`);
    expect(revoked.headers.location).toBe('/admin/users');
    expect((await browser.get('/admin/users')).body).toContain('Invite cancelled');

    const ed = await createUser(t.db, { email: 'ed@example.com', password: PASSWORD, name: 'Ed' });
    await browser.get('/admin/users');
    await browser.post(`/admin/users/${String(ed.id)}/role`, { role: 'admin' });
    expect((await browser.get('/admin/users')).body).toContain('Role changed');

    const confirm = await browser.get(`/admin/users/${String(ed.id)}/remove`);
    expect(confirm.body).toContain('Remove Ed?');
    await browser.post(`/admin/users/${String(ed.id)}/remove`);
    const after = await browser.get('/admin/users');
    expect(after.body).toContain('Removed');
    expect(after.body).not.toContain('ed@example.com');
  });

  it('refuses changes to yourself and CSRF-less posts', async () => {
    const browser = await setup();
    // The owner, signed in here, was the first user created.
    const self = await browser.post('/admin/users/1/role', { role: 'editor' });
    expect(self.statusCode).toBe(403);
    const noToken = await browser.post(
      '/admin/users/invites',
      { email: '', role: 'editor' },
      {
        csrf: null,
      },
    );
    expect(noToken.statusCode).toBe(403);
  });

  it('makes a reset link for someone, and emails it when it can', async () => {
    const browser = await setup({ email: true });
    const ed = await createUser(t.db, { email: 'ed@example.com', password: PASSWORD, name: 'Ed' });
    await browser.get('/admin/users');
    const made = await browser.post(`/admin/users/${String(ed.id)}/reset-link`);
    expect(made.body).toContain('Reset link emailed to Ed');
    expect(made.body).toContain('expires in 24 hours');
    expect(t.outbox[0]?.to).toBe('ed@example.com');
    const link = linkIn(made.body);
    expect(link).toMatch(/^\/admin\/reset\?token=/);
    expect((await new TestClient(t.app).get(link)).statusCode).toBe(200);
  });
});

describe('accepting an invite', () => {
  it('shows a friendly page for a bad link and needs the CSRF token', async () => {
    await setup();
    const guest = new TestClient(t.app);
    const bad = await guest.get('/admin/invite?token=nope');
    expect(bad.statusCode).toBe(400);
    expect(bad.body).toContain('This invite doesn&#39;t work');
    const noToken = await guest.post(
      '/admin/invite',
      { token: 'nope', name: 'X', email: 'x@example.com', password: PASSWORD, confirm: PASSWORD },
      { csrf: null },
    );
    expect(noToken.statusCode).toBe(403);
  });
});

describe('forgot password', () => {
  it('explains the command when email is not set up', async () => {
    await setup();
    const page = await new TestClient(t.app).get('/admin/forgot');
    expect(page.body).toContain('pagelet reset-password');
    expect(page.body).not.toContain('name="email"');
  });

  it('emails a reset link, and answers the same for unknown addresses', async () => {
    await setup({ email: true });
    const guest = new TestClient(t.app);
    const form = await guest.get('/admin/forgot');
    expect(form.body).toContain('Send reset link');

    const known = await guest.post('/admin/forgot', { email: 'owner@example.com' });
    const unknown = await guest.post('/admin/forgot', { email: 'nobody@example.com' });
    expect(known.statusCode).toBe(200);
    expect(unknown.statusCode).toBe(200);
    const text = (body: string) =>
      body.replace(/(owner|nobody)@example\.com/g, 'X').replace(/value="[^"]+"/g, '');
    expect(text(known.body)).toBe(text(unknown.body));

    await new Promise((resolve) => setImmediate(resolve));
    expect(t.outbox).toHaveLength(1);
    const mail = t.outbox[0];
    expect(mail?.to).toBe('owner@example.com');
    expect(mail?.subject).toBe('Choose a new password for PageLet');
    const link = /(\/admin\/reset\?token=\S+)/.exec(mail?.text ?? '')?.[1] ?? '';
    expect((await guest.get(link)).statusCode).toBe(200);
  });
});
