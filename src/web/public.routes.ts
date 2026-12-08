/**
 * The public site: home, space pages and nested page URLs like
 * /tutorials/linux/permissions, plus search and tag lists. Thin: the
 * services decide what a reader may see; these routes only pick the template.
 *
 * Static routes (/admin, /healthz, /search, /tags…) win over the parametric
 * /:space ones in Fastify's router, and space slugs can't use those names.
 */
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { SEARCH_QUERY_MAX, type SearchService } from '../modules/search/search.service.js';
import type { SettingsService } from '../modules/settings/settings.service.js';
import { hideFromSearchEngines } from '../modules/settings/seo.settings.js';
import { siteDescription } from '../modules/settings/site.settings.js';
import { hitOf } from '../modules/stats/stats.hooks.js';
import type { StatsService } from '../modules/stats/stats.service.js';
import type { TagsService } from '../modules/tags/tags.service.js';
import { notFound } from '../shared/errors.js';
import { flattenTree } from '../shared/tree.js';
import { HOME_LATEST, pageHref, type PublicService, type Reader } from './public.service.js';

/** Results in the Ctrl+K box; the full results page shows more. */
const QUICK_RESULTS = 8;

const searchQuery = z.object({
  q: z
    .string()
    .max(SEARCH_QUERY_MAX * 2)
    .default(''),
});

const readerOf = (request: FastifyRequest): Reader => ({ signedIn: request.auth !== null });

/** Signed-in readers may see private spaces, so their pages must never sit in a shared cache. */
function setCaching(request: FastifyRequest, reply: FastifyReply): void {
  reply.header(
    'cache-control',
    request.auth ? 'private, no-store' : 'public, max-age=0, must-revalidate',
  );
}

export function publicRoutes(deps: {
  publicSite: PublicService;
  search: SearchService;
  tags: TagsService;
  settings: SettingsService;
  stats: StatsService;
}): FastifyPluginAsync {
  const site = deps.publicSite;

  return async (app) => {
    // Also covers files like images that robots.txt can't reach in every crawler.
    app.addHook('onSend', async (_request, reply) => {
      if (deps.settings.get(hideFromSearchEngines)) reply.header('x-robots-tag', 'noindex');
    });

    // { stats: true }: a page people read, counted in the visitor statistics.
    const page = { config: { stats: true } };

    app.get('/', page, async (request, reply) => {
      const reader = readerOf(request);
      setCaching(request, reply);
      return reply.view('web/home.eta', {
        ...site.home(reader, HOME_LATEST),
        siteDescription: deps.settings.get(siteDescription),
        currentSpace: null,
      });
    });

    // The full results page; works without JavaScript.
    app.get('/search', page, async (request, reply) => {
      const reader = readerOf(request);
      const { q } = searchQuery.parse(request.query);
      const query = q.trim().slice(0, SEARCH_QUERY_MAX);
      const results = query ? deps.search.search(reader, query) : [];
      if (query && !request.auth) deps.stats.search(hitOf(request), query, results.length);
      setCaching(request, reply);
      return reply.view('web/search.eta', {
        spaces: site.spaces(reader),
        currentSpace: null,
        query,
        results,
      });
    });

    // Instant results for the Ctrl+K box.
    app.get(
      '/api/search',
      { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } },
      async (request, reply) => {
        const { q } = searchQuery.parse(request.query);
        const results = deps.search.search(readerOf(request), q, QUICK_RESULTS);
        // Counted once the reader stops typing (see StatsService.search).
        if (!request.auth) deps.stats.search(hitOf(request), q, results.length);
        setCaching(request, reply);
        return { results };
      },
    );

    app.get('/tags/:tag', page, async (request, reply) => {
      const { tag: slug } = request.params as { tag: string };
      const reader = readerOf(request);
      const view = deps.tags.publicTag(reader, slug);
      if (!view) throw notFound();
      setCaching(request, reply);
      return reply.view('web/tag.eta', {
        ...view,
        spaces: site.spaces(reader),
        currentSpace: null,
      });
    });

    app.get('/:space', page, async (request, reply) => {
      const { space: slug } = request.params as { space: string };
      const view = site.space(readerOf(request), slug);
      if (!view) throw notFound();
      setCaching(request, reply);
      // Every page of the section as a card, in the order of its tree.
      const cards = flattenTree(view.tree).map((node) => ({
        ...node,
        space: view.space,
        href: pageHref(view.space, node),
      }));
      return reply.view('web/space.eta', {
        ...view,
        cards,
        spaces: site.spaces(readerOf(request)),
        currentSpace: view.space,
        href: (node: { path: string[] }) => pageHref(view.space, node),
      });
    });

    app.get('/:space/*', page, async (request, reply) => {
      const params = request.params as { space: string; '*': string };
      const slugs = params['*'].split('/').filter(Boolean);
      const reader = readerOf(request);
      if (slugs.length === 0) return reply.redirect(`/${params.space}`, 301);

      const view = site.page(reader, params.space, slugs);
      if (!view) {
        const path = `/${[params.space, ...slugs].join('/')}`;
        const target = site.redirect(reader, path);
        if (target) return reply.redirect(target, 301);
        throw notFound();
      }
      setCaching(request, reply);
      return reply.view('web/page.eta', {
        ...view,
        tags: deps.tags.forPage(view.page.id),
        spaces: site.spaces(reader),
        currentSpace: view.space,
        href: (node: { path: string[] }) => pageHref(view.space, node),
      });
    });
  };
}
