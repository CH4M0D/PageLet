/**
 * The Settings screen: site details, search engines, uploads and email.
 * Each section is its own small form, so saving one never touches another.
 * Owners and admins only (checked in the services).
 */
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { SUPPORTED_LOCALES } from '../../i18n/index.js';
import { AppError, forbidden } from '../../shared/errors.js';
import { setFlash } from '../../shared/flash.js';
import { fieldErrors, keepValues, type FieldErrors } from '../../shared/forms.js';
import type { Actor } from '../../shared/types.js';
import { can } from '../auth/permissions.js';
import { currentUser } from '../auth/session.js';
import { testEmail } from '../email/email.messages.js';
import type { EmailService } from '../email/email.service.js';
import { SMTP_SECURITY } from '../email/email.settings.js';
import { UPLOAD_LIMIT_CEILING_MB } from '../media/media.settings.js';
import type { StatsService } from '../stats/stats.service.js';
import { emailForm, generalForm, searchForm, statsForm, uploadsForm } from './settings.schemas.js';
import type { SiteSettingsService } from './site-settings.service.js';
import { timeZones } from './site.settings.js';

type Section = 'general' | 'search' | 'stats' | 'uploads' | 'email';

interface PageState {
  section?: Section;
  values?: Record<string, string>;
  errors?: FieldErrors;
  /** Result of "Send test email". */
  test?: { ok: boolean; message: string };
}

export function settingsRoutes(deps: {
  siteSettings: SiteSettingsService;
  email: EmailService;
  stats: StatsService;
}): FastifyPluginAsync {
  const { siteSettings, email, stats } = deps;

  const manager = (request: FastifyRequest): Actor & { email: string; name: string } => {
    const user = currentUser(request);
    if (!can(user.role, 'settings.manage')) throw forbidden();
    return user;
  };

  const render = (request: FastifyRequest, reply: FastifyReply, state: PageState = {}) => {
    manager(request);
    const general = siteSettings.general();
    const smtp = email.view();
    const saved: Record<Section, Record<string, string>> = {
      general: { ...general },
      search: siteSettings.hiddenFromSearch() ? { hide: 'on' } : {},
      stats: stats.enabled() ? { enabled: 'on' } : {},
      uploads: { maxUploadMb: String(siteSettings.uploadLimitMb()) },
      email: {
        host: smtp?.host ?? '',
        port: String(smtp?.port ?? 587),
        security: smtp?.security ?? 'starttls',
        username: smtp?.username ?? '',
        fromAddress: smtp?.fromAddress ?? '',
        fromName: smtp?.fromName ?? '',
      },
    };
    if (state.section && state.values) saved[state.section] = state.values;
    const failed = state.errors !== undefined;
    return reply.status(failed ? 400 : 200).view('admin/settings.eta', {
      values: saved,
      errors: state.section && state.errors ? { [state.section]: state.errors } : {},
      languages: SUPPORTED_LOCALES,
      timeZones: timeZones(),
      securities: SMTP_SECURITY,
      uploadCeiling: UPLOAD_LIMIT_CEILING_MB,
      smtp,
      emailReady: email.isConfigured(),
      test: state.test ?? null,
    });
  };

  /** Parses one section's form; on a problem re-renders the page with messages. */
  const parse = async <S extends z.ZodType>(
    request: FastifyRequest,
    reply: FastifyReply,
    section: Section,
    schema: S,
  ): Promise<z.infer<S> | undefined> => {
    const parsed = schema.safeParse(request.body);
    if (parsed.success) return parsed.data;
    const t = reply.locals?.t;
    await render(request, reply, {
      section,
      values: keepValues(request.body),
      errors: t ? fieldErrors(parsed.error, t) : {},
    });
    return undefined;
  };

  const saved = (reply: FastifyReply, anchor: string) => {
    setFlash(reply, 'settings.saved');
    return reply.redirect(`/admin/settings#${anchor}`, 303);
  };

  return async (app) => {
    app.get('/settings', async (request, reply) => render(request, reply));

    app.post('/settings/general', async (request, reply) => {
      const actor = manager(request);
      const input = await parse(request, reply, 'general', generalForm);
      if (!input) return reply;
      siteSettings.saveGeneral(actor, input);
      return saved(reply, 'general');
    });

    app.post('/settings/search', async (request, reply) => {
      const actor = manager(request);
      const input = await parse(request, reply, 'search', searchForm);
      if (!input) return reply;
      siteSettings.saveSearch(actor, input.hide);
      return saved(reply, 'search');
    });

    app.post('/settings/stats', async (request, reply) => {
      const actor = manager(request);
      const input = await parse(request, reply, 'stats', statsForm);
      if (!input) return reply;
      const wasOn = stats.enabled();
      stats.setEnabled(actor, input.enabled);
      setFlash(reply, wasOn && !input.enabled ? 'settings.stats.turnedOff' : 'settings.saved');
      return reply.redirect('/admin/settings#stats', 303);
    });

    app.post('/settings/uploads', async (request, reply) => {
      const actor = manager(request);
      const input = await parse(request, reply, 'uploads', uploadsForm);
      if (!input) return reply;
      siteSettings.saveUploadLimit(actor, input.maxUploadMb);
      return saved(reply, 'uploads');
    });

    app.post('/settings/email', async (request, reply) => {
      const actor = manager(request);
      const input = await parse(request, reply, 'email', emailForm);
      if (!input) return reply;
      email.save(actor, input);
      return saved(reply, 'email');
    });

    app.post('/settings/email/remove', async (request, reply) => {
      email.remove(manager(request));
      setFlash(reply, 'settings.email.removed');
      return reply.redirect('/admin/settings#email', 303);
    });

    app.post(
      '/settings/email/test',
      { config: { rateLimit: { max: 10, timeWindow: '15 minutes' } } },
      async (request, reply) => {
        const actor = manager(request);
        const t = reply.locals?.t;
        if (!t || !reply.locals) return render(request, reply);
        try {
          await email.send(
            actor.email,
            testEmail(t, { site: reply.locals.siteName, name: actor.name }),
          );
        } catch (error) {
          if (!(error instanceof AppError)) throw error;
          reply.log.warn({ err: error.cause ?? error }, 'test email failed');
          return render(request, reply, {
            test: { ok: false, message: t(error.messageKey, error.params) },
          });
        }
        return render(request, reply, {
          test: { ok: true, message: t('settings.email.testSent', { email: actor.email }) },
        });
      },
    );
  };
}
