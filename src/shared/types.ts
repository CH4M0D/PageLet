/**
 * Domain types shared by several modules. Types used by only one module live
 * in that module instead.
 */

export const ROLES = ['owner', 'admin', 'editor'] as const;
export type Role = (typeof ROLES)[number];

export interface User {
  id: number;
  email: string;
  name: string;
  role: Role;
  createdAt: number;
  updatedAt: number;
  lastLoginAt: number | null;
}

/** Whoever is making a change: services check permissions and record authorship with it. */
export interface Actor {
  id: number;
  role: Role;
}

export interface UserWithPassword extends User {
  passwordHash: string;
}

export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];
