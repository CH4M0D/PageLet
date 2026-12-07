/**
 * SQL for invites. Like every token we hand out, only the hash of an invite
 * token is stored.
 */
import type { Db } from '../../db/connection.js';
import type { Role } from '../../shared/types.js';

export interface Invite {
  id: number;
  /** null: a copyable link that anyone holding it can use. */
  email: string | null;
  role: Role;
  expiresAt: number;
  createdAt: number;
  createdByName: string | null;
}

interface InviteRow {
  id: number;
  email: string | null;
  role: Role;
  expires_at: number;
  created_at: number;
  created_by_name: string | null;
}

const toInvite = (row: InviteRow): Invite => ({
  id: row.id,
  email: row.email,
  role: row.role,
  expiresAt: row.expires_at,
  createdAt: row.created_at,
  createdByName: row.created_by_name,
});

export interface NewInvite {
  email: string | null;
  role: Role;
  tokenHash: string;
  expiresAt: number;
  createdBy: number;
}

export interface InvitesRepository {
  create(invite: NewInvite, now: number): Invite;
  /** Unused, unexpired invites, newest first. */
  listPending(now: number): Invite[];
  findById(id: number): Invite | undefined;
  findValid(tokenHash: string, now: number): Invite | undefined;
  /** Marks the invite used and returns it, if it was still valid. */
  consume(tokenHash: string, now: number): Invite | undefined;
  delete(id: number): boolean;
}

const SELECT = `SELECT i.id, i.email, i.role, i.expires_at, i.created_at, u.name AS created_by_name
  FROM invites i LEFT JOIN users u ON u.id = i.created_by`;

export function createInvitesRepository(db: Db): InvitesRepository {
  const insert = db.prepare<[string | null, Role, string, number, number, number], { id: number }>(
    `INSERT INTO invites (email, role, token_hash, expires_at, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
  );
  const pending = db.prepare<[number], InviteRow>(
    `${SELECT} WHERE i.used_at IS NULL AND i.expires_at > ? ORDER BY i.created_at DESC, i.id DESC`,
  );
  const byId = db.prepare<[number], InviteRow>(`${SELECT} WHERE i.id = ?`);
  const valid = db.prepare<[string, number], InviteRow>(
    `${SELECT} WHERE i.token_hash = ? AND i.used_at IS NULL AND i.expires_at > ?`,
  );
  const consume = db.prepare<[number, string, number], { id: number }>(
    `UPDATE invites SET used_at = ?
     WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? RETURNING id`,
  );
  const remove = db.prepare<[number]>('DELETE FROM invites WHERE id = ?');

  const findById = (id: number): Invite | undefined => {
    const row = byId.get(id);
    return row && toInvite(row);
  };

  return {
    create(invite, now) {
      const row = insert.get(
        invite.email,
        invite.role,
        invite.tokenHash,
        invite.expiresAt,
        invite.createdBy,
        now,
      );
      const created = row && findById(row.id);
      if (!created) throw new Error('Inserting an invite returned no row');
      return created;
    },
    listPending: (now) => pending.all(now).map(toInvite),
    findById,
    findValid: (tokenHash, now) => {
      const row = valid.get(tokenHash, now);
      return row && toInvite(row);
    },
    consume: (tokenHash, now) => {
      const row = consume.get(now, tokenHash, now);
      return row && findById(row.id);
    },
    delete: (id) => remove.run(id).changes > 0,
  };
}
