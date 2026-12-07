/**
 * What the dashboard shows. The "Getting started" checklist is worked out
 * from real data (not ticked by hand), so it stays truthful.
 */
import type { MessageKey } from '../i18n/index.js';
import { can, type Capability } from '../modules/auth/permissions.js';
import type { Role } from '../shared/types.js';
import type { DashboardRepository } from './dashboard.repository.js';

export interface ChecklistItem {
  id: string;
  label: MessageKey;
  done: boolean;
  /** Where to go to do it. Absent until that part of the admin exists, or if this person can't. */
  href?: string;
}

interface Step extends ChecklistItem {
  /** Needed to follow the link. */
  capability?: Capability;
}

export interface DashboardService {
  checklist(role: Role): ChecklistItem[];
}

export function createDashboardService(deps: {
  repository: DashboardRepository;
  hasLogo: () => boolean;
}): DashboardService {
  return {
    checklist(role) {
      const counts = deps.repository.counts();
      const steps: Step[] = [
        {
          id: 'space',
          label: 'admin.dashboard.steps.space',
          done: counts.spaces > 0,
          href: '/admin/spaces/new',
        },
        {
          id: 'page',
          label: 'admin.dashboard.steps.page',
          done: counts.publishedPages > 0,
          href: '/admin/spaces',
        },
        {
          id: 'logo',
          label: 'admin.dashboard.steps.logo',
          done: deps.hasLogo(),
          href: '/admin/appearance#logo',
          capability: 'appearance.manage',
        },
        {
          id: 'invite',
          label: 'admin.dashboard.steps.invite',
          done: counts.users > 1,
          href: '/admin/users',
          capability: 'users.manage',
        },
        {
          id: 'backups',
          label: 'admin.dashboard.steps.backups',
          done: counts.successfulBackups > 0,
        },
      ];
      return steps.map(({ capability, href, ...item }) =>
        href && (!capability || can(role, capability)) ? { ...item, href } : item,
      );
    },
  };
}
