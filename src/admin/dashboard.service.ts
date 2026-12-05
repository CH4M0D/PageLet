/**
 * What the dashboard shows. The "Getting started" checklist is worked out
 * from real data (not ticked by hand), so it stays truthful.
 */
import type { MessageKey } from '../i18n/index.js';
import type { DashboardRepository } from './dashboard.repository.js';

export interface ChecklistItem {
  id: string;
  label: MessageKey;
  done: boolean;
  /** Where to go to do it. Absent until that part of the admin exists. */
  href?: string;
}

export interface DashboardService {
  checklist(): ChecklistItem[];
}

export function createDashboardService(deps: {
  repository: DashboardRepository;
  hasLogo: () => boolean;
}): DashboardService {
  return {
    checklist() {
      const counts = deps.repository.counts();
      return [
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
        { id: 'logo', label: 'admin.dashboard.steps.logo', done: deps.hasLogo() },
        { id: 'invite', label: 'admin.dashboard.steps.invite', done: counts.users > 1 },
        {
          id: 'backups',
          label: 'admin.dashboard.steps.backups',
          done: counts.successfulBackups > 0,
        },
      ];
    },
  };
}
