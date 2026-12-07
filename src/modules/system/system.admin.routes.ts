/**
 * The System screen (owner only): version and updates, health, and how much
 * memory and disk the site uses. Updating itself happens on the server
 * (`sudo docsite update`), which takes a backup first and rolls back if the
 * new version doesn't start.
 */
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { forbidden } from '../../shared/errors.js';
import { setFlash } from '../../shared/flash.js';
import { formatBytes } from '../../shared/format.js';
import type { Actor } from '../../shared/types.js';
import { can } from '../auth/permissions.js';
import { currentUser } from '../auth/session.js';
import type { BackupsService } from '../backups/backups.service.js';
import type { SystemService } from './system.service.js';
import type { UpdatesService } from './updates.js';

export function systemAdminRoutes(deps: {
  system: SystemService;
  updates: UpdatesService;
  backups: BackupsService;
}): FastifyPluginAsync {
  const owner = (request: FastifyRequest): Actor => {
    const user = currentUser(request);
    if (!can(user.role, 'system.view')) throw forbidden();
    return user;
  };

  return async (app) => {
    app.get('/system', async (request, reply) => {
      owner(request);
      return reply.view('admin/system.eta', {
        stats: deps.system.stats(),
        health: deps.system.health(),
        lowDisk: deps.system.lowDisk(),
        updateCheck: deps.updates.enabled(),
        lastCheck: deps.updates.last(),
        available: deps.updates.available(),
        lastBackup: deps.backups.lastAttempt() ?? null,
        formatBytes,
      });
    });

    app.post(
      '/system/check-updates',
      { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } },
      async (request, reply) => {
        await deps.updates.check(owner(request));
        setFlash(reply, 'system.updates.checked');
        return reply.redirect('/admin/system#updates', 303);
      },
    );

    app.post('/system/update-check', async (request, reply) => {
      const on = (request.body as Record<string, unknown> | undefined)?.enabled === 'on';
      deps.updates.setEnabled(owner(request), on);
      setFlash(reply, 'system.updates.saved');
      return reply.redirect('/admin/system#updates', 303);
    });
  };
}
