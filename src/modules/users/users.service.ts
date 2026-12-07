/**
 * Managing who can sign in: invites, roles, removing people and handing out
 * password reset links.
 *
 * The rules (checked here, so they hold for every route):
 *  - owners and admins manage users; editors don't
 *  - only an owner can make someone an owner, or change or remove an owner
 *  - nobody changes their own role or removes themselves here, so a site can
 *    never lose its last owner
 */
import type { Db } from '../../db/connection.js';
import { conflict, forbidden, notFound, AppError } from '../../shared/errors.js';
import { randomToken, sha256 } from '../../shared/crypto.js';
import { DAY, type Clock } from '../../shared/time.js';
import type { Actor, Role, User } from '../../shared/types.js';
import type { AuthService } from '../auth/auth.service.js';
import { hashPassword } from '../auth/password.js';
import { assertCan, can } from '../auth/permissions.js';
import type { Invite, InvitesRepository } from './invites.repository.js';
import type { UsersRepository } from './users.repository.js';

export const INVITE_TTL = 7 * DAY;
/** Reset links made by an admin last longer than self-service ones: they are passed on by hand. */
export const ADMIN_RESET_TTL = DAY;

export interface UsersService {
  list(actor: Actor): { users: User[]; invites: Invite[] };
  get(actor: Actor, userId: number): User;
  /** Roles this person may give. */
  assignableRoles(actor: Actor): Role[];
  /** Whether this person may change the role of, remove or reset `target`. */
  canManage(actor: Actor, target: Pick<User, 'id' | 'role'>): boolean;
  invite(
    actor: Actor,
    input: { email: string | null; role: Role },
  ): { invite: Invite; token: string };
  revokeInvite(actor: Actor, inviteId: number): void;
  changeRole(actor: Actor, userId: number, role: Role): User;
  remove(actor: Actor, userId: number): User;
  createResetLink(actor: Actor, userId: number): { user: User; token: string };
  /** The invite behind a link, if it can still be used. */
  findInvite(token: string): Invite | undefined;
  acceptInvite(
    token: string,
    input: { name: string; email: string; password: string },
  ): Promise<User>;
}

export function createUsersService(deps: {
  db: Db;
  users: UsersRepository;
  invites: InvitesRepository;
  auth: AuthService;
  clock: Clock;
}): UsersService {
  const { users, invites, clock } = deps;

  const assignableRoles = (actor: Actor): Role[] => {
    if (!can(actor.role, 'users.manage')) return [];
    return actor.role === 'owner' ? ['owner', 'admin', 'editor'] : ['admin', 'editor'];
  };

  const canManage = (actor: Actor, target: Pick<User, 'id' | 'role'>): boolean =>
    can(actor.role, 'users.manage') &&
    target.id !== actor.id &&
    (target.role !== 'owner' || actor.role === 'owner');

  const managedUser = (actor: Actor, userId: number): User => {
    assertCan(actor, 'users.manage');
    const user = users.findById(userId);
    if (!user) throw notFound();
    if (!canManage(actor, user)) throw forbidden('users.errors.cantManage');
    return user;
  };

  const assertAssignable = (actor: Actor, role: Role): void => {
    if (!assignableRoles(actor).includes(role)) throw forbidden('users.errors.cantGiveRole');
  };

  return {
    list(actor) {
      assertCan(actor, 'users.manage');
      return { users: users.list(), invites: invites.listPending(clock()) };
    },

    get(actor, userId) {
      return managedUser(actor, userId);
    },

    assignableRoles,
    canManage,

    invite(actor, input) {
      assertCan(actor, 'users.manage');
      assertAssignable(actor, input.role);
      if (input.email && users.findByEmailWithPassword(input.email)) {
        throw conflict('users.errors.emailTaken');
      }
      const token = randomToken();
      const invite = invites.create(
        {
          email: input.email,
          role: input.role,
          tokenHash: sha256(token),
          expiresAt: clock() + INVITE_TTL,
          createdBy: actor.id,
        },
        clock(),
      );
      return { invite, token };
    },

    revokeInvite(actor, inviteId) {
      assertCan(actor, 'users.manage');
      const invite = invites.findById(inviteId);
      if (!invite) throw notFound();
      // An admin can't cancel an invite that would make someone an owner.
      assertAssignable(actor, invite.role);
      invites.delete(inviteId);
    },

    changeRole(actor, userId, role) {
      const user = managedUser(actor, userId);
      assertAssignable(actor, role);
      users.updateRole(user.id, role, clock());
      return { ...user, role };
    },

    remove(actor, userId) {
      const user = managedUser(actor, userId);
      // Sessions and reset links go with the account (ON DELETE CASCADE);
      // pages and images they made stay, without an author.
      users.delete(user.id);
      return user;
    },

    createResetLink(actor, userId) {
      const user = managedUser(actor, userId);
      return { user, token: deps.auth.createPasswordResetFor(user.id, ADMIN_RESET_TTL) };
    },

    findInvite: (token) => invites.findValid(sha256(token), clock()),

    async acceptInvite(token, input) {
      // Hash first, so the invite is only used up once we know we can finish.
      const passwordHash = await hashPassword(input.password);
      return deps.db.transaction(() => {
        const invite = invites.consume(sha256(token), clock());
        if (!invite) throw new AppError('BAD_REQUEST', 'invite.invalidLink');
        // An invite sent to an address can only make an account for it.
        const email = invite.email ?? input.email;
        if (users.findByEmailWithPassword(email)) throw conflict('invite.emailTaken');
        return users.create({ email, name: input.name, role: invite.role, passwordHash }, clock());
      })();
    },
  };
}
