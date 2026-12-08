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

const NAV: readonly NavItem[] = [
  { href: '/admin', label: 'admin.nav.dashboard' },
  { href: '/admin/spaces', label: 'admin.nav.spaces', capability: 'content.edit' },
  { href: '/admin/media', label: 'admin.nav.media', capability: 'media.manage' },
  { href: '/admin/stats', label: 'admin.nav.stats', capability: 'stats.view' },
  { href: '/admin/users', label: 'admin.nav.users', capability: 'users.manage' },
  {
    href: '/admin/appearance',
    label: 'admin.nav.appearance',
    capability: 'appearance.manage',
  },
  { href: '/admin/settings', label: 'admin.nav.settings', capability: 'settings.manage' },
  { href: '/admin/backups', label: 'admin.nav.backups', capability: 'backups.manage' },
  { href: '/admin/system', label: 'admin.nav.system', capability: 'system.view' },
];

export function navFor(role: Role): NavItem[] {
  return NAV.filter((item) => !item.capability || can(role, item.capability));
}
