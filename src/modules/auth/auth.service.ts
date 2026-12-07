/**
 * Signing in and out, sessions, lockouts and password resets.
 *
 * Sessions: a random 32-byte token goes in an HttpOnly cookie; only its hash
 * is stored. Each session has its own CSRF token. Sessions last 14 days and
 * are deleted on the server at sign-out, so a copied cookie stops working.
 *
 * Lockout: 5 wrong passwords for one email within 15 minutes locks that email
 * for 15 minutes. (Per-IP limits are handled by the rate limiter in the route.)
 */
import { AppError } from '../../shared/errors.js';
import { randomToken, sha256 } from '../../shared/crypto.js';
import { DAY, HOUR, MINUTE, type Clock } from '../../shared/time.js';
import type { Role, User } from '../../shared/types.js';
import type { UsersRepository } from '../users/users.repository.js';
import type { AuthRepository, SessionRecord } from './auth.repository.js';
import { dummyPasswordHash, hashPassword, verifyPassword } from './password.js';

export const SESSION_TTL = 14 * DAY;
export const MAX_FAILURES = 5;
export const FAILURE_WINDOW = 15 * MINUTE;
export const LOCK_DURATION = 15 * MINUTE;
export const RESET_TTL = 2 * HOUR;
/** Limits writes: last-seen time only needs to be roughly right. */
const TOUCH_INTERVAL = 5 * MINUTE;

export interface AuthContext {
  session: { id: number; csrfToken: string; expiresAt: number };
  user: { id: number; email: string; name: string; role: Role };
}

export interface ClientInfo {
  ip: string | null;
  userAgent: string | null;
}

export interface AuthService {
  login(
    email: string,
    password: string,
    client: ClientInfo,
  ): Promise<{ token: string; user: User }>;
  createSession(userId: number, client: ClientInfo): string;
  authenticate(token: string): AuthContext | undefined;
  logout(token: string): void;
  listSessions(userId: number): SessionRecord[];
  revokeSession(userId: number, sessionId: number): void;
  revokeOtherSessions(userId: number, currentSessionId: number): void;
  changePassword(
    userId: number,
    current: string,
    next: string,
    currentSessionId: number,
  ): Promise<void>;
  createPasswordReset(email: string): string | undefined;
  /** A reset link token for a known user (an admin resetting someone's password). */
  createPasswordResetFor(userId: number, ttl?: number): string;
  isResetTokenValid(token: string): boolean;
  resetPassword(token: string, password: string): Promise<void>;
  deleteExpiredSessions(): number;
  /** Checks a signed-in person's password again before something drastic (a restore). */
  confirmPassword(userId: number, password: string): Promise<boolean>;
}

export interface AuthServiceDeps {
  repository: AuthRepository;
  users: UsersRepository;
  clock: Clock;
}

const normalizeEmail = (email: string): string => email.trim().toLowerCase();

export function createAuthService({ repository, users, clock }: AuthServiceDeps): AuthService {
  const lockedError = (until: number): AppError =>
    new AppError('RATE_LIMITED', 'auth.login.locked', {
      params: { minutes: Math.max(1, Math.ceil((until - clock()) / MINUTE)) },
    });

  const recordFailure = (key: string): void => {
    const now = clock();
    const previous = repository.getAttempts(key);
    const fresh =
      !previous ||
      now - previous.windowStartedAt >= FAILURE_WINDOW ||
      (previous.lockedUntil !== null && previous.lockedUntil <= now);
    const failures = fresh ? 1 : previous.failures + 1;
    const lockedUntil = failures >= MAX_FAILURES ? now + LOCK_DURATION : null;
    repository.saveAttempts(key, {
      failures,
      windowStartedAt: fresh ? now : previous.windowStartedAt,
      lockedUntil,
    });
    if (lockedUntil !== null) throw lockedError(lockedUntil);
  };

  const service: AuthService = {
    async login(email, password, client) {
      const key = normalizeEmail(email);
      const attempts = repository.getAttempts(key);
      if (attempts?.lockedUntil && attempts.lockedUntil > clock()) {
        throw lockedError(attempts.lockedUntil);
      }

      const user = users.findByEmailWithPassword(key);
      const valid = user
        ? await verifyPassword(user.passwordHash, password)
        : await verifyPassword(await dummyPasswordHash(), password).then(() => false);

      if (!user || !valid) {
        recordFailure(key);
        throw new AppError('UNAUTHORIZED', 'auth.login.invalid');
      }

      repository.clearAttempts(key);
      users.recordLogin(user.id, clock());
      const { passwordHash: _omit, ...publicUser } = user;
      return { token: service.createSession(user.id, client), user: publicUser };
    },

    createSession(userId, client) {
      const token = randomToken();
      repository.createSession(
        {
          tokenHash: sha256(token),
          userId,
          csrfToken: randomToken(),
          expiresAt: clock() + SESSION_TTL,
          ip: client.ip,
          userAgent: client.userAgent?.slice(0, 300) ?? null,
        },
        clock(),
      );
      return token;
    },

    authenticate(token) {
      const tokenHash = sha256(token);
      const found = repository.findSession(tokenHash);
      if (!found) return undefined;
      const now = clock();
      if (found.expiresAt <= now) {
        repository.deleteSession(tokenHash);
        return undefined;
      }
      if (now - found.lastSeenAt > TOUCH_INTERVAL) repository.touchSession(found.id, now);
      return {
        session: { id: found.id, csrfToken: found.csrfToken, expiresAt: found.expiresAt },
        user: found.user,
      };
    },

    logout(token) {
      repository.deleteSession(sha256(token));
    },

    listSessions: (userId) => repository.listSessions(userId, clock()),

    revokeSession(userId, sessionId) {
      repository.deleteSessionById(sessionId, userId);
    },

    revokeOtherSessions(userId, currentSessionId) {
      repository.deleteSessionsForUser(userId, currentSessionId);
    },

    async confirmPassword(userId, password) {
      const user = users.findByIdWithPassword(userId);
      return user ? verifyPassword(user.passwordHash, password) : false;
    },

    async changePassword(userId, current, next, currentSessionId) {
      const user = users.findByIdWithPassword(userId);
      if (!user || !(await verifyPassword(user.passwordHash, current))) {
        throw new AppError('BAD_REQUEST', 'account.password.currentWrong');
      }
      users.updatePassword(userId, await hashPassword(next), clock());
      // Anyone else signed in with the old password is signed out.
      repository.deleteSessionsForUser(userId, currentSessionId);
    },

    createPasswordReset(email) {
      const user = users.findByEmailWithPassword(normalizeEmail(email));
      if (!user) return undefined;
      return service.createPasswordResetFor(user.id);
    },

    createPasswordResetFor(userId, ttl = RESET_TTL) {
      const token = randomToken();
      repository.createReset(userId, sha256(token), clock() + ttl, clock());
      return token;
    },

    isResetTokenValid: (token) => repository.findValidReset(sha256(token), clock()) !== undefined,

    async resetPassword(token, password) {
      // Hash first, so the token is only consumed once we know we can finish.
      const passwordHash = await hashPassword(password);
      const userId = repository.consumeReset(sha256(token), clock());
      if (userId === undefined) throw new AppError('BAD_REQUEST', 'auth.reset.invalidLink');
      users.updatePassword(userId, passwordHash, clock());
      repository.deleteSessionsForUser(userId);
      const user = users.findByIdWithPassword(userId);
      if (user) repository.clearAttempts(normalizeEmail(user.email));
    },

    deleteExpiredSessions: () => repository.deleteExpiredSessions(clock()),
  };
  return service;
}
