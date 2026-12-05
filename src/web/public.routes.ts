/**
 * The public site: home, space pages and nested page URLs like
 * /tutorials/linux/permissions. Thin: the public service decides what a
 * reader may see; these routes only pick the template.
 *
 * Static routes (/admin, /healthz, /theme.css…) win over these parametric
 * ones in Fastify's router, and space slugs can't use those names anyway.
 */
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { notFound } from '../shared/errors.js';
import { pageHref, type PublicService, type Reader } from './public.service.js';

const LATEST_COUNT = 8;

const readerOf = (request: FastifyRequest): Reader => ({ signedIn: request.auth !== null });

/** Signed-in readers may see private spaces, so their pages must never sit in a shared cache. */
function setCaching(request: FastifyRequest, reply: FastifyReply): void {
  reply.header(
    'cache-control',
    request.auth ? 'private, no-store' : 'public, max-age=0, must-revalidate',
  );
}

export function publicRoutes(deps: { publicSite: PublicService }): FastifyPluginAsync {
  const site = deps.publicSite;

  return async (app) => {
    app.get('/', async (request, reply) => {
      const reader = readerOf(request);
      setCaching(request, reply);
      return reply.view('web/home.eta', {
        spaces: site.spaces(reader),
        latest: site.latest(reader, LATEST_COUNT),
        currentSpace: null,
      });
    });

    app.get('/:space', async (request, reply) => {
      const { space: slug } = request.params as { space: string };
      const view = site.space(readerOf(request), slug);
      if (!view) throw notFound();
      setCaching(request, reply);
      return reply.view('web/space.eta', {
        ...view,
        spaces: site.spaces(readerOf(request)),
        currentSpace: view.space,
        href: (node: { path: string[] }) => pageHref(view.space, node),
      });
    });

    app.get('/:space/*', async (request, reply) => {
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
        spaces: site.spaces(reader),
        currentSpace: view.space,
        href: (node: { path: string[] }) => pageHref(view.space, node),
      });
    });
  };
}
