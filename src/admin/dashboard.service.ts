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

/** A problem or news for the people who can act on it. */
export interface Notice {
  id: 'update' | 'backups' | 'disk';
  label: MessageKey;
  params?: Record<string, string>;
  href: string;
  tone: 'info' | 'danger';
}

export interface SystemSignals {
  /** A newer version, if one is out. */
  update: string | null;
  backupsOverdue: boolean;
  lowDisk: boolean;
}

export interface DashboardService {
  checklist(role: Role): ChecklistItem[];
  /** This person closed the checklist (they can open it again). */
  checklistHidden(userId: number): boolean;
  setChecklistHidden(userId: number, hidden: boolean): void;
  notices(role: Role): Notice[];
}

export function createDashboardService(deps: {
  repository: DashboardRepository;
  hasLogo: () => boolean;
  notices: () => SystemSignals;
}): DashboardService {
  return {
    checklistHidden: (userId) => deps.repository.checklistHidden(userId),
    setChecklistHidden(userId, hidden) {
      deps.repository.setChecklistHidden(userId, hidden);
    },

    notices(role) {
      const signals = deps.notices();
      const list: Notice[] = [];
      if (signals.update && can(role, 'system.view')) {
        list.push({
          id: 'update',
          label: 'admin.dashboard.notices.update',
          params: { version: signals.update },
          href: '/admin/system#updates',
          tone: 'info',
        });
      }
      if (signals.backupsOverdue && can(role, 'backups.manage')) {
        list.push({
          id: 'backups',
          label: 'admin.dashboard.notices.backups',
          href: '/admin/backups',
          tone: 'danger',
        });
      }
      if (signals.lowDisk && can(role, 'backups.manage')) {
        list.push({
          id: 'disk',
          label: 'admin.dashboard.notices.disk',
          href: can(role, 'system.view') ? '/admin/system' : '/admin/backups',
          tone: 'danger',
        });
      }
      return list;
    },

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
          href: '/admin/backups',
          capability: 'backups.manage',
        },
      ];
      return steps.map(({ capability, href, ...item }) =>
        href && (!capability || can(role, capability)) ? { ...item, href } : item,
      );
    },
  };
}
