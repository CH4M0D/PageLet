/**
 * Public files from the Appearance screen: the generated stylesheets, the
 * logo and the favicon. Stylesheet URLs carry a `v` parameter that changes
 * with their content, and logo/favicon names are random and never reused, so
 * all of them can be cached for a year.
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { notFound } from '../../shared/errors.js';
import { BRAND_URL, type AppearanceService } from './appearance.service.js';
import { BRAND_FILENAME } from './brand-images.js';

const YEAR = 'public, max-age=31536000, immutable';

function sendCss(request: FastifyRequest, reply: FastifyReply, css: string) {
  const versioned = typeof (request.query as Record<string, unknown>).v === 'string';
  return reply
    .type('text/css; charset=utf-8')
    .header('cache-control', versioned ? YEAR : 'no-cache')
    .send(css);
}

export function appearanceRoutes(deps: {
  appearance: AppearanceService;
  brandDir: string;
}): FastifyPluginAsync {
  const { appearance } = deps;
  return async (app) => {
    app.get('/theme.css', (request, reply) => sendCss(request, reply, appearance.themeCss()));

    app.get('/custom.css', (request, reply) => sendCss(request, reply, appearance.customCss()));

    app.get(`${BRAND_URL}/:file`, async (request, reply) => {
      const { file } = request.params as { file: string };
      if (!BRAND_FILENAME.test(file)) throw notFound();
      const full = path.join(deps.brandDir, file);
      try {
        if (!(await stat(full)).isFile()) throw notFound();
      } catch {
        throw notFound();
      }
      return reply.type('image/png').header('cache-control', YEAR).send(createReadStream(full));
    });

    // Browsers ask for /favicon.ico by themselves, even without a <link>.
    app.get('/favicon.ico', async (_request, reply) => {
      const favicon = appearance.brand().favicon;
      if (!favicon) throw notFound();
      return reply.header('cache-control', 'no-cache').redirect(`${BRAND_URL}/${favicon.small}`);
    });
  };
}
