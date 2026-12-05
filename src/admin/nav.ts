/**
 * The admin's main navigation. Each entry names the capability it needs, so
 * people only see sections they can use. Add an entry here when a new admin
 * section is built.
 */
import type { MessageKey } from '../i18n/index.js';
import { can, type Capability } from '../modules/auth/permissions.js';
import type { Role } from '../shared/types.js';

export interface NavItem {
  href: string;
  label: MessageKey;
  capability?: Capability;
}

const NAV: readonly NavItem[] = [{ href: '/admin', label: 'admin.nav.dashboard' }];

export function navFor(role: Role): NavItem[] {
  return NAV.filter((item) => !item.capability || can(role, item.capability));
}
