/**
 * Files for machines: robots.txt, sitemap.xml and the RSS feed (feed.xml).
 *
 * All three describe the site as an anonymous visitor sees it, even when the
 * request comes from a signed-in browser: private spaces, drafts and
 * scheduled pages never appear, so these files can be cached and shared.
 */
import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import type { SettingsService } from '../modules/settings/settings.service.js';
import { hideFromSearchEngines } from '../modules/settings/seo.settings.js';
import { siteDescription, siteName } from '../modules/settings/site.settings.js';
import { notFound } from '../shared/errors.js';
import { escapeHtml as escapeXml } from '../shared/html.js';
import { siteOrigin } from '../shared/view-context.js';
import type { PublicService, Reader } from './public.service.js';

const ANONYMOUS: Reader = { signedIn: false };
export const FEED_ITEMS = 20;

const cacheFor = (reply: FastifyReply, seconds: number): FastifyReply =>
  reply.header('cache-control', `public, max-age=${seconds}`);

export function feedsRoutes(deps: {
  publicSite: PublicService;
  settings: SettingsService;
  publicUrl: string | undefined;
}): FastifyPluginAsync {
  return async (app) => {
    app.get('/robots.txt', async (request, reply) => {
      const origin = siteOrigin(request, deps.publicUrl);
      const body = deps.settings.get(hideFromSearchEngines)
        ? ['User-agent: *', 'Disallow: /']
        : [
            'User-agent: *',
            'Disallow: /admin',
            'Disallow: /setup',
            'Disallow: /api/',
            'Disallow: /search',
            '',
            `Sitemap: ${origin}/sitemap.xml`,
          ];
      return cacheFor(reply, 3600)
        .type('text/plain; charset=utf-8')
        .send(`${body.join('\n')}\n`);
    });

    app.get('/sitemap.xml', async (request, reply) => {
      // A hidden site offers search engines nothing to follow.
      if (deps.settings.get(hideFromSearchEngines)) throw notFound();
      const origin = siteOrigin(request, deps.publicUrl);
      const url = (path: string, lastmod?: number) =>
        `  <url><loc>${escapeXml(origin + path)}</loc>${
          lastmod ? `<lastmod>${new Date(lastmod).toISOString()}</lastmod>` : ''
        }</url>`;
      const pages = [...deps.publicSite.visible(ANONYMOUS).values()];
      const lines = [
        url('/'),
        ...deps.publicSite.spaces(ANONYMOUS).map((space) => url(`/${space.slug}`)),
        ...pages.map((page) => url(page.href, page.publishedAt)),
      ];
      return cacheFor(reply, 600)
        .type('application/xml; charset=utf-8')
        .send(
          `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${lines.join('\n')}\n</urlset>\n`,
        );
    });

    app.get('/feed.xml', async (request, reply) => {
      const origin = siteOrigin(request, deps.publicUrl);
      const name = deps.settings.get(siteName);
      const description = deps.settings.get(siteDescription) || name;
      const items = deps.publicSite
        .latest(ANONYMOUS, FEED_ITEMS)
        .map((page) =>
          [
            '    <item>',
            `      <title>${escapeXml(page.title)}</title>`,
            `      <link>${escapeXml(origin + page.href)}</link>`,
            `      <guid isPermaLink="false">${escapeXml(`${origin}/#page-${String(page.id)}`)}</guid>`,
            `      <pubDate>${new Date(page.publishedAt).toUTCString()}</pubDate>`,
            `      <category>${escapeXml(page.space.title)}</category>`,
            page.description
              ? `      <description>${escapeXml(page.description)}</description>`
              : '',
            '    </item>',
          ]
            .filter(Boolean)
            .join('\n'),
        );
      const body = [
        '<?xml version="1.0" encoding="UTF-8"?>',
        '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
        '  <channel>',
        `    <title>${escapeXml(name)}</title>`,
        `    <link>${escapeXml(`${origin}/`)}</link>`,
        `    <description>${escapeXml(description)}</description>`,
        `    <atom:link href="${escapeXml(`${origin}/feed.xml`)}" rel="self" type="application/rss+xml"/>`,
        ...items,
        '  </channel>',
        '</rss>',
        '',
      ];
      return cacheFor(reply, 600).type('application/rss+xml; charset=utf-8').send(body.join('\n'));
    });
  };
}
