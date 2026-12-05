/**
 * SQL for sessions, failed-login tracking and password-reset tokens.
 * Tokens are stored only as SHA-256 hashes (see shared/crypto.ts).
 */
import type { Db } from '../../db/connection.js';
import type { Role } from '../../shared/types.js';

export interface SessionRecord {
  id: number;
  userId: number;
  csrfToken: string;
  expiresAt: number;
  createdAt: number;
  lastSeenAt: number;
  ip: string | null;
  userAgent: string | null;
}

export interface SessionWithUser extends SessionRecord {
  user: { id: number; email: string; name: string; role: Role };
}

export interface LoginAttempts {
  failures: number;
  windowStartedAt: number;
  lockedUntil: number | null;
}

export interface NewSession {
  tokenHash: string;
  userId: number;
  csrfToken: string;
  expiresAt: number;
  ip: string | null;
  userAgent: string | null;
}

export interface AuthRepository {
  createSession(session: NewSession, now: number): void;
  findSession(tokenHash: string): SessionWithUser | undefined;
  touchSession(id: number, now: number): void;
  deleteSession(tokenHash: string): void;
  deleteSessionById(id: number, userId: number): boolean;
  deleteSessionsForUser(userId: number, exceptId?: number): void;
  listSessions(userId: number, now: number): SessionRecord[];
  deleteExpiredSessions(now: number): number;

  getAttempts(key: string): LoginAttempts | undefined;
  saveAttempts(key: string, attempts: LoginAttempts): void;
  clearAttempts(key: string): void;

  createReset(userId: number, tokenHash: string, expiresAt: number, now: number): void;
  /** Marks the token used and returns its user, if it is valid and unused. */
  consumeReset(tokenHash: string, now: number): number | undefined;
  findValidReset(tokenHash: string, now: number): number | undefined;
}

interface SessionRow {
  id: number;
  user_id: number;
  csrf_token: string;
  expires_at: number;
  created_at: number;
  last_seen_at: number;
  ip: string | null;
  user_agent: string | null;
}

const toSession = (row: SessionRow): SessionRecord => ({
  id: row.id,
  userId: row.user_id,
  csrfToken: row.csrf_token,
  expiresAt: row.expires_at,
  createdAt: row.created_at,
  lastSeenAt: row.last_seen_at,
  ip: row.ip,
  userAgent: row.user_agent,
});

export function createAuthRepository(db: Db): AuthRepository {
  const s = {
    insert: db.prepare(
      `INSERT INTO sessions (token_hash, user_id, csrf_token, expires_at, created_at, last_seen_at, ip, user_agent)
       VALUES (@tokenHash, @userId, @csrfToken, @expiresAt, @now, @now, @ip, @userAgent)`,
    ),
    find: db.prepare<[string], SessionRow & { email: string; name: string; role: Role }>(
      `SELECT s.*, u.email, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
    ),
    touch: db.prepare<[number, number]>('UPDATE sessions SET last_seen_at = ? WHERE id = ?'),
    delete: db.prepare<[string]>('DELETE FROM sessions WHERE token_hash = ?'),
    deleteById: db.prepare<[number, number]>('DELETE FROM sessions WHERE id = ? AND user_id = ?'),
    deleteForUser: db.prepare<[number, number]>(
      'DELETE FROM sessions WHERE user_id = ? AND id <> ?',
    ),
    list: db.prepare<[number, number], SessionRow>(
      'SELECT * FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY last_seen_at DESC',
    ),
    deleteExpired: db.prepare<[number]>('DELETE FROM sessions WHERE expires_at <= ?'),
  };
  const a = {
    get: db.prepare<
      [string],
      { failures: number; window_started_at: number; locked_until: number | null }
    >('SELECT failures, window_started_at, locked_until FROM login_attempts WHERE key = ?'),
    save: db.prepare(
      `INSERT INTO login_attempts (key, failures, window_started_at, locked_until)
       VALUES (@key, @failures, @windowStartedAt, @lockedUntil)
       ON CONFLICT (key) DO UPDATE SET failures = excluded.failures,
         window_started_at = excluded.window_started_at, locked_until = excluded.locked_until`,
    ),
    clear: db.prepare<[string]>('DELETE FROM login_attempts WHERE key = ?'),
  };
  const r = {
    insert: db.prepare<[number, string, number, number]>(
      'INSERT INTO password_resets (user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)',
    ),
    consume: db.prepare<[number, string, number], { user_id: number }>(
      `UPDATE password_resets SET used_at = ?
       WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? RETURNING user_id`,
    ),
    findValid: db.prepare<[string, number], { user_id: number }>(
      'SELECT user_id FROM password_resets WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?',
    ),
  };

  return {
    createSession(session, now) {
      s.insert.run({ ...session, now });
    },
    findSession(tokenHash) {
      const row = s.find.get(tokenHash);
      if (!row) return undefined;
      return {
        ...toSession(row),
        user: { id: row.user_id, email: row.email, name: row.name, role: row.role },
      };
    },
    touchSession(id, now) {
      s.touch.run(now, id);
    },
    deleteSession(tokenHash) {
      s.delete.run(tokenHash);
    },
    deleteSessionById: (id, userId) => s.deleteById.run(id, userId).changes > 0,
    deleteSessionsForUser(userId, exceptId = 0) {
      s.deleteForUser.run(userId, exceptId);
    },
    listSessions: (userId, now) => s.list.all(userId, now).map(toSession),
    deleteExpiredSessions: (now) => s.deleteExpired.run(now).changes,

    getAttempts(key) {
      const row = a.get.get(key);
      return (
        row && {
          failures: row.failures,
          windowStartedAt: row.window_started_at,
          lockedUntil: row.locked_until,
        }
      );
    },
    saveAttempts(key, attempts) {
      a.save.run({ key, ...attempts });
    },
    clearAttempts(key) {
      a.clear.run(key);
    },

    createReset(userId, tokenHash, expiresAt, now) {
      r.insert.run(userId, tokenHash, expiresAt, now);
    },
    consumeReset: (tokenHash, now) => r.consume.get(now, tokenHash, now)?.user_id,
    findValidReset: (tokenHash, now) => r.findValid.get(tokenHash, now)?.user_id,
  };
}
