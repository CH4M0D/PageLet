import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db/connection.js';
import { createAuthRepository } from '../../src/modules/auth/auth.repository.js';
import {
  createAuthService,
  LOCK_DURATION,
  MAX_FAILURES,
  RESET_TTL,
  SESSION_TTL,
  type AuthService,
} from '../../src/modules/auth/auth.service.js';
import { can } from '../../src/modules/auth/permissions.js';
import { createUsersRepository } from '../../src/modules/users/users.repository.js';
import { AppError } from '../../src/shared/errors.js';
import { fixedClock, MINUTE } from '../../src/shared/time.js';
import { createTestDb, createUser, START_TIME } from '../helpers/app.js';

const client = { ip: '203.0.113.5', userAgent: 'Mozilla/5.0 Firefox/130.0' };
const PASSWORD = 'correct horse battery';

let db: Db;
let auth: AuthService;
let clock: ReturnType<typeof fixedClock>;
let userId: number;

beforeEach(async () => {
  db = await createTestDb();
  clock = fixedClock(START_TIME);
  auth = createAuthService({
    repository: createAuthRepository(db),
    users: createUsersRepository(db),
    clock,
  });
  userId = (await createUser(db, { email: 'ada@example.com', password: PASSWORD })).id;
});

async function loginError(email: string, password: string): Promise<AppError> {
  try {
    await auth.login(email, password, client);
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error('expected login to fail');
}

describe('login', () => {
  it('signs in with the right password, ignoring email case and spaces', async () => {
    const { token, user } = await auth.login('  ADA@example.com ', PASSWORD, client);
    expect(user.email).toBe('ada@example.com');
    expect(auth.authenticate(token)?.user.id).toBe(userId);
  });

  it('stores only a hash of the session token', async () => {
    const { token } = await auth.login('ada@example.com', PASSWORD, client);
    const stored = db.prepare('SELECT token_hash FROM sessions').get() as { token_hash: string };
    expect(stored.token_hash).not.toBe(token);
    expect(stored.token_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('gives the same error for a wrong password and an unknown email', async () => {
    expect((await loginError('ada@example.com', 'wrong password')).messageKey).toBe(
      'auth.login.invalid',
    );
    expect((await loginError('nobody@example.com', 'wrong password')).messageKey).toBe(
      'auth.login.invalid',
    );
  });

  it(`locks an account after ${MAX_FAILURES} wrong passwords, even for the right one`, async () => {
    for (let i = 1; i < MAX_FAILURES; i++) {
      expect((await loginError('ada@example.com', 'nope')).code).toBe('UNAUTHORIZED');
    }
    const locked = await loginError('ada@example.com', 'nope');
    expect(locked.code).toBe('RATE_LIMITED');
    expect(locked.params).toEqual({ minutes: 15 });
    expect((await loginError('ada@example.com', PASSWORD)).code).toBe('RATE_LIMITED');

    clock.advance(LOCK_DURATION);
    await expect(auth.login('ada@example.com', PASSWORD, client)).resolves.toBeDefined();
  });

  it('locks unknown emails the same way, so lockouts reveal nothing', async () => {
    for (let i = 1; i < MAX_FAILURES; i++) await loginError('ghost@example.com', 'x');
    expect((await loginError('ghost@example.com', 'x')).code).toBe('RATE_LIMITED');
  });

  it('forgets old failures after the 15-minute window', async () => {
    for (let i = 1; i < MAX_FAILURES; i++) await loginError('ada@example.com', 'nope');
    clock.advance(16 * MINUTE);
    expect((await loginError('ada@example.com', 'nope')).code).toBe('UNAUTHORIZED');
  });

  it('a successful login resets the failure count', async () => {
    for (let i = 1; i < MAX_FAILURES; i++) await loginError('ada@example.com', 'nope');
    await auth.login('ada@example.com', PASSWORD, client);
    expect((await loginError('ada@example.com', 'nope')).code).toBe('UNAUTHORIZED');
  });
});

describe('sessions', () => {
  it('expire after 14 days', async () => {
    const { token } = await auth.login('ada@example.com', PASSWORD, client);
    clock.advance(SESSION_TTL - 1);
    expect(auth.authenticate(token)).toBeDefined();
    clock.advance(1);
    expect(auth.authenticate(token)).toBeUndefined();
  });

  it('stop working after sign-out', async () => {
    const { token } = await auth.login('ada@example.com', PASSWORD, client);
    auth.logout(token);
    expect(auth.authenticate(token)).toBeUndefined();
  });

  it('each have their own CSRF token', async () => {
    const a = await auth.login('ada@example.com', PASSWORD, client);
    const b = await auth.login('ada@example.com', PASSWORD, client);
    expect(auth.authenticate(a.token)?.session.csrfToken).not.toBe(
      auth.authenticate(b.token)?.session.csrfToken,
    );
  });

  it('"sign out everywhere else" keeps only the current session', async () => {
    const current = await auth.login('ada@example.com', PASSWORD, client);
    const other = await auth.login('ada@example.com', PASSWORD, client);
    const currentId = auth.authenticate(current.token)?.session.id ?? 0;
    auth.revokeOtherSessions(userId, currentId);
    expect(auth.authenticate(current.token)).toBeDefined();
    expect(auth.authenticate(other.token)).toBeUndefined();
  });

  it("can't revoke another user's session", async () => {
    const other = await createUser(db, { email: 'bob@example.com', password: PASSWORD });
    const { token } = await auth.login('bob@example.com', PASSWORD, client);
    const sessionId = auth.authenticate(token)?.session.id ?? 0;
    auth.revokeSession(userId, sessionId);
    expect(auth.authenticate(token)?.user.id).toBe(other.id);
  });
});

describe('password changes and resets', () => {
  it('changing the password requires the current one and signs out other sessions', async () => {
    const current = await auth.login('ada@example.com', PASSWORD, client);
    const other = await auth.login('ada@example.com', PASSWORD, client);
    const currentId = auth.authenticate(current.token)?.session.id ?? 0;

    await expect(
      auth.changePassword(userId, 'wrong', 'a new long password', currentId),
    ).rejects.toThrow(AppError);
    await auth.changePassword(userId, PASSWORD, 'a new long password', currentId);
    expect(auth.authenticate(current.token)).toBeDefined();
    expect(auth.authenticate(other.token)).toBeUndefined();
    await expect(
      auth.login('ada@example.com', 'a new long password', client),
    ).resolves.toBeDefined();
  });

  it('reset links work once, sign out every session, and unlock the account', async () => {
    const { token: session } = await auth.login('ada@example.com', PASSWORD, client);
    for (let i = 0; i < MAX_FAILURES; i++)
      await loginError('ada@example.com', 'nope').catch(() => undefined);

    const reset = auth.createPasswordReset('ada@example.com') ?? '';
    expect(auth.isResetTokenValid(reset)).toBe(true);
    await auth.resetPassword(reset, 'brand new password');

    expect(auth.authenticate(session)).toBeUndefined();
    expect(auth.isResetTokenValid(reset)).toBe(false);
    await expect(auth.resetPassword(reset, 'another password!!')).rejects.toThrow(AppError);
    await expect(
      auth.login('ada@example.com', 'brand new password', client),
    ).resolves.toBeDefined();
  });

  it('reset links expire', async () => {
    const reset = auth.createPasswordReset('ada@example.com') ?? '';
    clock.advance(RESET_TTL);
    expect(auth.isResetTokenValid(reset)).toBe(false);
  });

  it('gives no reset link for unknown emails', () => {
    expect(auth.createPasswordReset('nobody@example.com')).toBeUndefined();
  });
});

describe('permissions', () => {
  it('matches the role table in the plan', () => {
    expect(can('editor', 'content.edit')).toBe(true);
    expect(can('editor', 'users.manage')).toBe(false);
    expect(can('admin', 'users.manage')).toBe(true);
    expect(can('admin', 'backups.restore')).toBe(false);
    expect(can('owner', 'backups.restore')).toBe(true);
    expect(can('admin', 'system.view')).toBe(false);
  });
});
