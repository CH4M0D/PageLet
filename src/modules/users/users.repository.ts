/**
 * SQL for the `users` table. Rows are mapped to camelCase domain objects here
 * so that nothing outside a repository knows the column names.
 */
import type { Db } from '../../db/connection.js';
import type { Role, User, UserWithPassword } from '../../shared/types.js';

interface UserRow {
  id: number;
  email: string;
  name: string;
  role: Role;
  password_hash: string;
  created_at: number;
  updated_at: number;
  last_login_at: number | null;
}

const toUser = (row: UserRow): User => ({
  id: row.id,
  email: row.email,
  name: row.name,
  role: row.role,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  lastLoginAt: row.last_login_at,
});

const toUserWithPassword = (row: UserRow): UserWithPassword => ({
  ...toUser(row),
  passwordHash: row.password_hash,
});

export interface NewUser {
  email: string;
  name: string;
  role: Role;
  passwordHash: string;
}

export interface UsersRepository {
  create(user: NewUser, now: number): User;
  findById(id: number): User | undefined;
  findByEmailWithPassword(email: string): UserWithPassword | undefined;
  findByIdWithPassword(id: number): UserWithPassword | undefined;
  updateProfile(id: number, fields: { name: string; email: string }, now: number): void;
  updatePassword(id: number, passwordHash: string, now: number): void;
  recordLogin(id: number, now: number): void;
  updateRole(id: number, role: Role, now: number): void;
  delete(id: number): boolean;
  /** Everyone, owners first, then by name. */
  list(): User[];
  count(): number;
}

export function createUsersRepository(db: Db): UsersRepository {
  const insert = db.prepare<[string, string, Role, string, number, number], UserRow>(
    `INSERT INTO users (email, name, role, password_hash, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?) RETURNING *`,
  );
  const byId = db.prepare<[number], UserRow>('SELECT * FROM users WHERE id = ?');
  const byEmail = db.prepare<[string], UserRow>('SELECT * FROM users WHERE email = ?');
  const profile = db.prepare<[string, string, number, number]>(
    'UPDATE users SET name = ?, email = ?, updated_at = ? WHERE id = ?',
  );
  const password = db.prepare<[string, number, number]>(
    'UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?',
  );
  const login = db.prepare<[number, number]>('UPDATE users SET last_login_at = ? WHERE id = ?');
  const countAll = db.prepare<[], { n: number }>('SELECT COUNT(*) AS n FROM users');
  const role = db.prepare<[Role, number, number]>(
    'UPDATE users SET role = ?, updated_at = ? WHERE id = ?',
  );
  const remove = db.prepare<[number]>('DELETE FROM users WHERE id = ?');
  const all = db.prepare<[], UserRow>(
    `SELECT * FROM users
     ORDER BY CASE role WHEN 'owner' THEN 0 WHEN 'admin' THEN 1 ELSE 2 END, name COLLATE NOCASE, id`,
  );

  return {
    create(user, now) {
      const row = insert.get(user.email, user.name, user.role, user.passwordHash, now, now);
      if (!row) throw new Error('Inserting a user returned no row');
      return toUser(row);
    },
    findById: (id) => {
      const row = byId.get(id);
      return row && toUser(row);
    },
    findByEmailWithPassword: (email) => {
      const row = byEmail.get(email);
      return row && toUserWithPassword(row);
    },
    findByIdWithPassword: (id) => {
      const row = byId.get(id);
      return row && toUserWithPassword(row);
    },
    updateProfile(id, fields, now) {
      profile.run(fields.name, fields.email, now, id);
    },
    updatePassword(id, passwordHash, now) {
      password.run(passwordHash, now, id);
    },
    recordLogin(id, now) {
      login.run(now, id);
    },
    updateRole(id, value, now) {
      role.run(value, now, id);
    },
    delete: (id) => remove.run(id).changes > 0,
    list: () => all.all().map(toUser),
    count: () => countAll.get()?.n ?? 0,
  };
}
