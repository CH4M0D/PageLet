/**
 * Who may do what. Services call `assertCan` before doing anything that
 * needs a role, so permissions hold no matter which route (or future API)
 * calls the service.
 */
import { forbidden } from '../../shared/errors.js';
import type { Role } from '../../shared/types.js';

const CAPABILITIES = {
  'content.edit': ['owner', 'admin', 'editor'],
  // Deleting a space removes every page in it, so editors can't.
  'spaces.delete': ['owner', 'admin'],
  'media.manage': ['owner', 'admin', 'editor'],
  'users.manage': ['owner', 'admin'],
  'appearance.manage': ['owner', 'admin'],
  'settings.manage': ['owner', 'admin'],
  'backups.manage': ['owner', 'admin'],
  'backups.restore': ['owner'],
  // Export and import of the whole site as a .zip.
  'site.transfer': ['owner', 'admin'],
  'system.view': ['owner'],
  // "Update now": replaces the running version (a backup is made first).
  'system.update': ['owner'],
  // Visitor statistics: everyone who works on the content.
  'stats.view': ['owner', 'admin', 'editor'],
} as const satisfies Record<string, readonly Role[]>;

export type Capability = keyof typeof CAPABILITIES;

export function can(role: Role, capability: Capability): boolean {
  return (CAPABILITIES[capability] as readonly Role[]).includes(role);
}

export function assertCan(actor: { role: Role }, capability: Capability): void {
  if (!can(actor.role, capability)) throw forbidden();
}
