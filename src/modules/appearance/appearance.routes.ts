/**
 * Serves the generated theme stylesheet. The `v` query parameter changes
 * whenever the CSS changes, so the response can be cached for a year.
 */
import type { FastifyPluginAsync } from 'fastify';
import type { AppearanceService } from './appearance.service.js';

export function appearanceRoutes(service: AppearanceService): FastifyPluginAsync {
  return async (app) => {
    app.get('/theme.css', (request, reply) => {
      const versioned = typeof (request.query as Record<string, unknown>).v === 'string';
      return reply
        .type('text/css; charset=utf-8')
        .header('cache-control', versioned ? 'public, max-age=31536000, immutable' : 'no-cache')
        .send(service.themeCss());
    });
  };
}
