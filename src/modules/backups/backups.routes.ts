/**
 * The Backups screen (owners and admins; restoring is for owners only):
 * the list with downloads, "Create backup now", the daily schedule, and the
 * restore flow with a password check.
 *
 * A restore finishes when the app restarts, so the last step shows a
 * "restoring" page that waits for the site to come back.
 */
import { createReadStream } from 'node:fs';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError, forbidden } from '../../shared/errors.js';
import { setFlash } from '../../shared/flash.js';
import { formatBytes } from '../../shared/format.js';
import type { Actor } from '../../shared/types.js';
import type { AuthService } from '../auth/auth.service.js';
import { can } from '../auth/permissions.js';
import { currentUser } from '../auth/session.js';
import { BACKUP_FILENAME } from './backup-archive.js';
import { KEEP_MAX } from './backups.settings.js';
import type { BackupsService } from './backups.service.js';

const fileParam = z.object({ filename: z.string().regex(BACKUP_FILENAME) });

const scheduleForm = z.object({
  enabled: z.literal('on').optional(),
  keep: z.coerce.number().int().min(1).max(KEEP_MAX).catch(14),
});

const restoreForm = z.object({ password: z.string().max(1000).default('') });

/** Long enough for a large backup to be checked and copied. */
const BACKUP_RATE = { max: 10, timeWindow: '10 minutes' };

export function backupsRoutes(deps: {
  backups: BackupsService;
  auth: AuthService;
  requestRestart: (() => void) | undefined;
}): FastifyPluginAsync {
  const { backups } = deps;

  const manager = (request: FastifyRequest): Actor => {
    const user = currentUser(request);
    if (!can(user.role, 'backups.manage')) throw forbidden();
    return user;
  };

  const render = async (
    request: FastifyRequest,
    reply: FastifyReply,
    error?: string,
  ): Promise<FastifyReply> => {
    const user = manager(request);
    return reply.status(error ? 400 : 200).view('admin/backups/list.eta', {
      backups: backups.list(),
      last: backups.lastAttempt() ?? null,
      lastRestore: (await backups.lastRestore()) ?? null,
      schedule: backups.schedule(),
      keepMax: KEEP_MAX,
      canRestore: can(user.role, 'backups.restore'),
      canTransfer: can(user.role, 'site.transfer'),
      error: error ?? '',
      formatBytes,
    });
  };

  return async (app) => {
    app.get('/backups', async (request, reply) => render(request, reply));

    app.post('/backups', { config: { rateLimit: BACKUP_RATE } }, async (request, reply) => {
      const actor = manager(request);
      try {
        await backups.create('manual', actor);
      } catch (error) {
        if (!(error instanceof AppError) || error.code === 'FORBIDDEN') throw error;
        reply.log.error({ err: error.cause ?? error }, 'manual backup failed');
        return render(request, reply, reply.locals?.t(error.messageKey, error.params));
      }
      setFlash(reply, 'backups.created');
      return reply.redirect('/admin/backups', 303);
    });

    app.post('/backups/schedule', async (request, reply) => {
      const actor = manager(request);
      const form = scheduleForm.parse(request.body);
      backups.saveSchedule(actor, { enabled: form.enabled === 'on', keep: form.keep });
      setFlash(reply, 'backups.scheduleSaved');
      return reply.redirect('/admin/backups#schedule', 303);
    });

    app.get('/backups/:filename/download', async (request, reply) => {
      const { filename } = fileParam.parse(request.params);
      const file = backups.path(manager(request), filename);
      return reply
        .header('content-type', 'application/gzip')
        .header('content-disposition', `attachment; filename="${filename}"`)
        .send(createReadStream(file));
    });

    const confirmPage = async (
      request: FastifyRequest,
      reply: FastifyReply,
      filename: string,
      error?: string,
    ) => {
      const user = currentUser(request);
      if (!can(user.role, 'backups.restore')) throw forbidden();
      let manifest = null;
      let unusable = '';
      try {
        manifest = await backups.manifest(user, filename);
      } catch (problem) {
        if (!(problem instanceof AppError) || problem.code === 'FORBIDDEN') throw problem;
        unusable = reply.locals?.t(problem.messageKey, problem.params) ?? '';
      }
      const backup = backups.list().find((b) => b.filename === filename);
      return reply.status(error || unusable ? 400 : 200).view('admin/backups/restore.eta', {
        backup,
        manifest,
        unusable,
        error: error ?? '',
        formatBytes,
      });
    };

    app.get('/backups/:filename/restore', async (request, reply) =>
      confirmPage(request, reply, fileParam.parse(request.params).filename),
    );

    app.post(
      '/backups/:filename/restore',
      { config: { rateLimit: BACKUP_RATE } },
      async (request, reply) => {
        const { filename } = fileParam.parse(request.params);
        const user = currentUser(request);
        if (!can(user.role, 'backups.restore')) throw forbidden();
        const { password } = restoreForm.parse(request.body);
        const t = reply.locals?.t;
        if (!(await deps.auth.confirmPassword(user.id, password))) {
          return confirmPage(request, reply, filename, t?.('backups.restore.wrongPassword'));
        }
        try {
          await backups.requestRestore(user, filename);
        } catch (error) {
          if (!(error instanceof AppError) || error.code === 'FORBIDDEN') throw error;
          return confirmPage(request, reply, filename, t?.(error.messageKey, error.params));
        }
        request.log.warn({ filename, by: user.id }, 'restore requested; restarting');
        // Restart once the page has reached the browser.
        if (deps.requestRestart) {
          const restart = deps.requestRestart;
          reply.raw.once('finish', () => {
            setTimeout(restart, 500);
          });
        }
        return reply.view('admin/backups/restarting.eta', {
          filename,
          automatic: deps.requestRestart !== undefined,
        });
      },
    );
  };
}
