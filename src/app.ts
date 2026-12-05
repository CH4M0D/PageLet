/**
 * Builds the Fastify app from its dependencies, without starting it.
 *
 * server.ts calls this with the real database and config; tests call it with
 * an in-memory database and use `app.inject()` instead of a network port.
 * Every module is wired here, so this file is the map of the whole server.
 */
import fastifyHelmet from '@fastify/helmet';
import fastifyStatic from '@fastify/static';
import fastifyView from '@fastify/view';
import { Eta } from 'eta';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from './config.js';
import type { Db } from './db/connection.js';
import { createTranslator, DEFAULT_LOCALE } from './i18n/index.js';
import { createSystemRepository } from './modules/system/system.repository.js';
import { systemRoutes } from './modules/system/system.routes.js';
import { createSystemService } from './modules/system/system.service.js';
import { registerErrorHandling } from './shared/error-handler.js';
import { APP_VERSION, CLIENT_STYLES_DIR, VIEWS_DIR } from './shared/paths.js';

export interface AppDeps {
  config: Config;
  db: Db;
}

export async function buildApp({ config, db }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: config.env === 'test' ? false : { level: config.logLevel },
    trustProxy: config.trustProxy,
    // Rejects oversized JSON bodies early. Uploads have their own, larger limit.
    bodyLimit: 2 * 1024 * 1024,
  });

  await app.register(fastifyHelmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'"],
        connectSrc: ["'self'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        upgradeInsecureRequests: config.isProduction ? [] : null,
      },
    },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
    // HSTS is set by Caddy, which knows whether HTTPS is actually in use.
    strictTransportSecurity: false,
  });

  await app.register(fastifyView, {
    engine: { eta: new Eta({ autoEscape: true }) },
    templates: VIEWS_DIR,
    production: config.isProduction,
  });

  await app.register(fastifyStatic, {
    root: CLIENT_STYLES_DIR,
    prefix: '/assets/styles/',
    maxAge: config.isProduction ? '1h' : 0,
  });

  const t = createTranslator(DEFAULT_LOCALE);
  registerErrorHandling(app, t);

  const systemService = createSystemService({
    repository: createSystemRepository(db),
    version: APP_VERSION,
    onDatabaseError: (error) => {
      app.log.error({ err: error }, 'health check: database is not responding');
    },
  });
  await app.register(systemRoutes(systemService));

  return app;
}
