/**
 * Counts public page views and "not found" answers after the response has
 * gone out, so counting never slows a reader down or breaks a page.
 *
 * A route is a page view when it says so: `{ config: { stats: true } }`.
 * Signed-in team members are never counted.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { StatsService } from './stats.service.js';
import { cleanPath, type Hit } from './visitor.js';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Count a successful GET of this route as a page view. */
    stats?: boolean;
  }
}

/** Addresses that are never pages people read. */
const NOT_PAGES = /^\/(admin|api|assets|media|setup|healthz|theme\.css|custom\.css)(\/|$)/;

const header = (request: FastifyRequest, name: string): string => {
  const value = request.headers[name];
  return (Array.isArray(value) ? value[0] : value) ?? '';
};

export function hitOf(request: FastifyRequest): Hit {
  const url = new URL(request.url, 'http://localhost');
  const purpose = `${header(request, 'sec-purpose')} ${header(request, 'purpose')}`;
  return {
    ip: request.ip,
    userAgent: header(request, 'user-agent'),
    acceptLanguage: header(request, 'accept-language'),
    referer: header(request, 'referer'),
    host: request.host,
    path: cleanPath(url.pathname),
    query: url.searchParams,
    optedOut: header(request, 'dnt') === '1' || header(request, 'sec-gpc') === '1',
    prefetch: /prefetch|prerender/i.test(purpose) || header(request, 'x-moz') === 'prefetch',
  };
}

const isHtml = (reply: FastifyReply): boolean =>
  String(reply.getHeader('content-type') ?? '').startsWith('text/html');

export function registerStatsCollector(app: FastifyInstance, stats: StatsService): void {
  app.addHook('onResponse', async (request, reply) => {
    if (request.method !== 'GET' || request.auth) return;
    try {
      if (reply.statusCode === 200 && request.routeOptions.config.stats === true) {
        stats.pageView(hitOf(request));
      } else if (reply.statusCode === 404 && isHtml(reply)) {
        const hit = hitOf(request);
        if (!NOT_PAGES.test(hit.path)) stats.notFound(hit);
      }
    } catch (error) {
      request.log.warn({ err: error }, 'visitor statistics: counting failed');
    }
  });
}
