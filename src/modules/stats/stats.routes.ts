/**
 * The Statistics screen (/admin/stats) and its live numbers
 * (/admin/api/stats/live, polled by the admin script every 15 seconds).
 */
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { createTranslator } from '../../i18n/index.js';
import { forbidden } from '../../shared/errors.js';
import type { SettingsService } from '../settings/settings.service.js';
import { siteLanguage } from '../settings/site.settings.js';
import type { PublicService } from '../../web/public.service.js';
import { can } from '../auth/permissions.js';
import { currentUser } from '../auth/session.js';
import { RANGES, type StatsService } from './stats.service.js';
import { buildStatsView, liveView, type TitleOf } from './stats.view.js';

/** ?range=…, for the Statistics screen and the dashboard. */
export const rangeQuery = z.object({ range: z.enum(RANGES).catch('7d') });

/** Page titles as an anonymous reader sees them: those are the pages that were counted. */
export function titlesFrom(publicSite: PublicService): TitleOf {
  const reader = { signedIn: false };
  return (path) => {
    const [space, ...slugs] = path.split('/').filter(Boolean);
    if (!space) return undefined;
    if (slugs.length === 0) return publicSite.space(reader, space)?.space.title;
    return publicSite.page(reader, space, slugs)?.page.title;
  };
}

export function statsRoutes(deps: {
  stats: StatsService;
  publicSite: PublicService;
  settings: SettingsService;
}): FastifyPluginAsync {
  const viewer = (request: FastifyRequest): void => {
    if (!can(currentUser(request).role, 'stats.view')) throw forbidden();
  };
  const titleOf = titlesFrom(deps.publicSite);

  return async (app) => {
    app.get('/stats', async (request, reply) => {
      viewer(request);
      const { range } = rangeQuery.parse(request.query);
      const locals = reply.locals;
      const enabled = deps.stats.enabled();
      // Always set for an HTML page; the check satisfies the type.
      if (!locals) throw forbidden();
      const t = locals.t;
      return reply.view('admin/stats.eta', {
        enabled,
        canManage: can(currentUser(request).role, 'settings.manage'),
        stats: enabled
          ? buildStatsView(deps.stats.report(range), { t, locale: locals.lang, titleOf })
          : null,
        live: enabled ? liveView(deps.stats.live(), { t, locale: locals.lang, titleOf }) : null,
      });
    });

    // A JSON route has no template locals: use the site's language directly.
    app.get('/api/stats/live', async (request) => {
      viewer(request);
      const locale = deps.settings.get(siteLanguage);
      return liveView(deps.stats.live(), { t: createTranslator(locale), locale, titleOf });
    });
  };
}
