/**
 * Who may manage whom, invites and accepting them, removing people and
 * reset links: the rules live in the users service, so they're tested here.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../../src/db/connection.js';
import { createAuthRepository } from '../../src/modules/auth/auth.repository.js';
import { createAuthService, type AuthService } from '../../src/modules/auth/auth.service.js';
import { createInvitesRepository } from '../../src/modules/users/invites.repository.js';
import { createUsersRepository } from '../../src/modules/users/users.repository.js';
import {
  ADMIN_RESET_TTL,
  createUsersService,
  INVITE_TTL,
  type UsersService,
} from '../../src/modules/users/users.service.js';
import { fixedClock, HOUR } from '../../src/shared/time.js';
import type { User } from '../../src/shared/types.js';
import { createTestDb, createUser, START_TIME } from '../helpers/app.js';

const PASSWORD = 'correct horse battery';

let db: Db;
let clock: ReturnType<typeof fixedClock>;
let auth: AuthService;
let service: UsersService;
let owner: User;
let admin: User;
let editor: User;

beforeEach(async () => {
  db = await createTestDb();
  clock = fixedClock(START_TIME);
  const users = createUsersRepository(db);
  auth = createAuthService({ repository: createAuthRepository(db), users, clock });
  service = createUsersService({
    db,
    users,
    invites: createInvitesRepository(db),
    auth,
    clock,
  });
  owner = await createUser(db, { email: 'owner@example.com', password: PASSWORD, role: 'owner' });
  admin = await createUser(db, { email: 'admin@example.com', password: PASSWORD, role: 'admin' });
  editor = await createUser(db, { email: 'ed@example.com', password: PASSWORD, role: 'editor' });
});

/** Matches the AppError a refused action throws. */
const forbidden = expect.objectContaining({ code: 'FORBIDDEN' }) as Error;

describe('who manages whom', () => {
  it('keeps editors out', () => {
    expect(() => service.list(editor)).toThrow(forbidden);
    expect(() => service.invite(editor, { email: null, role: 'editor' })).toThrow(forbidden);
    expect(service.assignableRoles(editor)).toEqual([]);
  });

  it('lets admins manage admins and editors, but not owners', () => {
    expect(service.assignableRoles(admin)).toEqual(['admin', 'editor']);
    expect(service.canManage(admin, editor)).toBe(true);
    expect(service.canManage(admin, owner)).toBe(false);
    expect(() => service.changeRole(admin, owner.id, 'editor')).toThrow(forbidden);
    expect(() => service.changeRole(admin, editor.id, 'owner')).toThrow(forbidden);
    expect(() => service.invite(admin, { email: null, role: 'owner' })).toThrow(forbidden);
    expect(service.changeRole(admin, editor.id, 'admin').role).toBe('admin');
  });

  it('lets owners make owners', () => {
    expect(service.changeRole(owner, admin.id, 'owner').role).toBe('owner');
    // ...and change other owners back.
    expect(service.changeRole(owner, admin.id, 'editor').role).toBe('editor');
  });

  it('never lets anyone change or remove themselves, so an owner always remains', () => {
    expect(service.canManage(owner, owner)).toBe(false);
    expect(() => service.changeRole(owner, owner.id, 'editor')).toThrow(forbidden);
    expect(() => service.remove(owner, owner.id)).toThrow(forbidden);
  });

  it('lists owners first', () => {
    const names = service.list(owner).users.map((u) => u.email);
    expect(names[0]).toBe('owner@example.com');
    expect(names).toHaveLength(3);
  });
});

describe('invites', () => {
  it('makes a link that creates an account with the invited role', async () => {
    const { token, invite } = service.invite(owner, { email: null, role: 'admin' });
    expect(invite.expiresAt).toBe(START_TIME + INVITE_TTL);
    expect(service.list(owner).invites).toHaveLength(1);
    expect(service.findInvite(token)?.role).toBe('admin');

    const user = await service.acceptInvite(token, {
      name: 'Grace',
      email: 'grace@example.com',
      password: PASSWORD,
    });
    expect(user).toMatchObject({ name: 'Grace', email: 'grace@example.com', role: 'admin' });
    // Used once, then gone from the list.
    expect(service.findInvite(token)).toBeUndefined();
    expect(service.list(owner).invites).toHaveLength(0);
    await expect(
      service.acceptInvite(token, {
        name: 'Again',
        email: 'again@example.com',
        password: PASSWORD,
      }),
    ).rejects.toMatchObject({ messageKey: 'invite.invalidLink' });
  });

  it('uses the invited address, whatever is typed', async () => {
    const { token } = service.invite(owner, { email: 'kim@example.com', role: 'editor' });
    const user = await service.acceptInvite(token, {
      name: 'Kim',
      email: 'someone-else@example.com',
      password: PASSWORD,
    });
    expect(user.email).toBe('kim@example.com');
  });

  it('refuses an address that already has an account, and keeps the invite usable', async () => {
    expect(() => service.invite(owner, { email: 'ed@example.com', role: 'editor' })).toThrow(
      expect.objectContaining({ code: 'CONFLICT' }),
    );
    const { token } = service.invite(owner, { email: null, role: 'editor' });
    await expect(
      service.acceptInvite(token, { name: 'Ed', email: 'ED@example.com', password: PASSWORD }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    // The failed attempt rolled back: the link still works.
    expect(service.findInvite(token)).toBeDefined();
  });

  it('expires after a week', () => {
    const { token } = service.invite(owner, { email: null, role: 'editor' });
    clock.advance(INVITE_TTL);
    expect(service.findInvite(token)).toBeUndefined();
    expect(service.list(owner).invites).toHaveLength(0);
  });

  it('can be cancelled, but an admin cannot cancel an owner invite', () => {
    const forOwner = service.invite(owner, { email: null, role: 'owner' });
    expect(() => {
      service.revokeInvite(admin, forOwner.invite.id);
    }).toThrow(forbidden);
    service.revokeInvite(owner, forOwner.invite.id);
    expect(service.findInvite(forOwner.token)).toBeUndefined();
  });
});

describe('removing people and resetting passwords', () => {
  it('removes a person and signs them out everywhere', () => {
    const token = auth.createSession(editor.id, { ip: null, userAgent: null });
    expect(auth.authenticate(token)).toBeDefined();
    service.remove(admin, editor.id);
    expect(auth.authenticate(token)).toBeUndefined();
    expect(service.list(owner).users.map((u) => u.id)).not.toContain(editor.id);
  });

  it('makes a reset link that lasts a day', () => {
    const { token } = service.createResetLink(admin, editor.id);
    expect(auth.isResetTokenValid(token)).toBe(true);
    clock.advance(ADMIN_RESET_TTL - HOUR);
    expect(auth.isResetTokenValid(token)).toBe(true);
    clock.advance(HOUR);
    expect(auth.isResetTokenValid(token)).toBe(false);
    expect(() => service.createResetLink(admin, owner.id)).toThrow(forbidden);
  });
});
