/**
 * Public system endpoints. `/healthz` needs no login and reveals nothing
 * sensitive: only whether the app and its database respond, and the version.
 */
import type { FastifyPluginAsync } from 'fastify';
import type { SystemService } from './system.service.js';

export function systemRoutes(service: SystemService): FastifyPluginAsync {
  // eslint-disable-next-line @typescript-eslint/require-await -- Fastify plugins are async by contract
  return async (app) => {
    app.get('/healthz', (_request, reply) => {
      const health = service.health();
      return reply
        .status(health.ok ? 200 : 503)
        .header('cache-control', 'no-store')
        .send(health);
    });
  };
}
