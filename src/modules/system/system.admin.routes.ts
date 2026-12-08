/**
 * The System screen (owner only): version and updates, health, and how much
 * memory and disk the site uses. Updating happens on the server, either with
 * `sudo pagelet update` or with "Update now" here (see updater.ts). Both make
 * a backup first and roll back if the new version doesn't start.
 */
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { createTranslator, type MessageKey, type Translate } from '../../i18n/index.js';
import { AppError, forbidden } from '../../shared/errors.js';
import { setFlash } from '../../shared/flash.js';
import { formatBytes } from '../../shared/format.js';
import { DAY, type Clock } from '../../shared/time.js';
import type { Actor } from '../../shared/types.js';
import type { AuthService } from '../auth/auth.service.js';
import { can } from '../auth/permissions.js';
import { currentUser } from '../auth/session.js';
import type { BackupsService } from '../backups/backups.service.js';
import type { SettingsService } from '../settings/settings.service.js';
import { siteLanguage } from '../settings/site.settings.js';
import type { SystemService } from './system.service.js';
import type { UpdateStatus, UpdaterService } from './updater.js';
import type { UpdatesService } from './updates.js';

const updateForm = z.object({ password: z.string().max(1000).default('') });

/** What the System page and its progress box say about an update from the admin. */
export interface UpdateProgress {
  /** Still going: the page keeps asking. */
  busy: boolean;
  ok: boolean;
  text: string;
}

const STEPS: Record<string, MessageKey> = {
  waiting: 'system.update.step.waiting',
  checking: 'system.update.step.checking',
  downloading: 'system.update.step.downloading',
  backup: 'system.update.step.backup',
  restarting: 'system.update.step.restarting',
  'rolling-back': 'system.update.step.rollingBack',
};

export function updateProgress(status: UpdateStatus, t: Translate): UpdateProgress {
  if (status.state === 'requested' || status.state === 'running') {
    return { busy: true, ok: true, text: t(STEPS[status.step] ?? 'system.update.step.checking') };
  }
  if (status.state === 'done') {
    return status.step === 'current'
      ? { busy: false, ok: true, text: t('system.update.result.current') }
      : { busy: false, ok: true, text: t('system.update.result.updated', { version: status.to }) };
  }
  const failed = (key: MessageKey, params?: Record<string, string>): UpdateProgress => ({
    busy: false,
    ok: false,
    text: t(key, params),
  });
  switch (status.step) {
    case 'rolled-back':
      return failed('system.update.result.rolledBack', { version: status.to, from: status.from });
    case 'not-started':
      return failed('system.update.result.notStarted');
    case 'timed-out':
      return failed('system.update.result.timedOut');
    default:
      return failed('system.update.result.failed', {
        reason: status.message || t('system.update.result.unknown'),
      });
  }
}

export function systemAdminRoutes(deps: {
  system: SystemService;
  updates: UpdatesService;
  updater: UpdaterService;
  backups: BackupsService;
  auth: AuthService;
  settings: SettingsService;
  clock: Clock;
}): FastifyPluginAsync {
  const owner = (request: FastifyRequest): Actor => {
    const user = currentUser(request);
    if (!can(user.role, 'system.view')) throw forbidden();
    return user;
  };

  /** The last update from the admin, while it runs and for a day after. */
  const recentUpdate = () => {
    const status = deps.updater.status();
    if (!status) return null;
    const busy = status.state === 'requested' || status.state === 'running';
    return busy || deps.clock() - status.at < DAY ? status : null;
  };

  const page = (request: FastifyRequest, reply: FastifyReply, updateError = '') => {
    const user = owner(request);
    const t = reply.locals?.t;
    const recent = recentUpdate();
    return reply.status(updateError ? 400 : 200).view('admin/system.eta', {
      stats: deps.system.stats(),
      health: deps.system.health(),
      lowDisk: deps.system.lowDisk(),
      updateCheck: deps.updates.enabled(),
      lastCheck: deps.updates.last(),
      available: deps.updates.available(),
      canUpdate: can(user.role, 'system.update') && deps.updater.ready(),
      progress: recent && t ? updateProgress(recent, t) : null,
      updateError,
      lastBackup: deps.backups.lastAttempt() ?? null,
      formatBytes,
    });
  };

  return async (app) => {
    app.get('/system', async (request, reply) => page(request, reply));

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

    app.post(
      '/system/update',
      { config: { rateLimit: { max: 5, timeWindow: '10 minutes' } } },
      async (request, reply) => {
        const user = owner(request);
        if (!can(user.role, 'system.update')) throw forbidden();
        const t = reply.locals?.t;
        const { password } = updateForm.parse(request.body);
        if (!deps.updater.ready() || !deps.updates.available()) {
          return page(request, reply, t?.('system.update.unavailable'));
        }
        if (!(await deps.auth.confirmPassword(user.id, password))) {
          return page(request, reply, t?.('system.update.wrongPassword'));
        }
        try {
          deps.updater.request(user);
        } catch (error) {
          if (!(error instanceof AppError) || error.code === 'FORBIDDEN') throw error;
          return page(request, reply, t?.(error.messageKey, error.params));
        }
        request.log.warn({ by: user.id }, 'update requested from the admin');
        return reply.redirect('/admin/system#updates', 303);
      },
    );

    // Polled by the System page while an update runs. Answers even while
    // the site restarts into the new version, since the status is a file.
    app.get('/api/system/update-status', async (request) => {
      owner(request);
      const recent = recentUpdate();
      const t = createTranslator(deps.settings.get(siteLanguage));
      return recent ? updateProgress(recent, t) : { busy: false, ok: true, text: '' };
    });
  };
}
