/**
 * Builds the Fastify app from its dependencies, without starting it.
 *
 * server.ts calls this with the real database and config; tests call it with
 * an in-memory database and use `app.inject()` instead of a network port.
 * Every module is wired here, so this file is the map of the whole server.
 */
import { existsSync } from 'node:fs';
import fastifyCookie from '@fastify/cookie';
import fastifyFormbody from '@fastify/formbody';
import fastifyHelmet from '@fastify/helmet';
import fastifyMultipart from '@fastify/multipart';
import { createPortabilityRepository } from './modules/portability/portability.repository.js';
import { createSiteExporter } from './modules/portability/site-export.js';
import { createSiteImporter } from './modules/portability/site-import.js';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import fastifyView from '@fastify/view';
import { Eta } from 'eta';
import Fastify, { type FastifyInstance } from 'fastify';
import { adminRoutes } from './admin/admin.routes.js';
import { createDashboardRepository } from './admin/dashboard.repository.js';
import { createDashboardService } from './admin/dashboard.service.js';
import type { Config } from './config.js';
import type { Db } from './db/connection.js';
import { appearanceRoutes } from './modules/appearance/appearance.routes.js';
import { createAppearanceService } from './modules/appearance/appearance.service.js';
import { createBrandImages } from './modules/appearance/brand-images.js';
import path from 'node:path';
import { createAuthRepository } from './modules/auth/auth.repository.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { createAuthService } from './modules/auth/auth.service.js';
import {
  createEmailService,
  smtpTransport,
  type TransportFactory,
} from './modules/email/email.service.js';
import { registerSession } from './modules/auth/session.js';
import { createMediaRepository } from './modules/media/media.repository.js';
import { createMediaService } from './modules/media/media.service.js';
import { createVideoLookup } from './modules/media/video-lookup.js';
import type { WebFetch } from './shared/web.js';
import { createBackupsRepository } from './modules/backups/backups.repository.js';
import { createBackupsService } from './modules/backups/backups.service.js';
import { createUpdatesService } from './modules/system/updates.js';
import { createUpdaterService } from './modules/system/updater.js';
import { latestSchemaVersion } from './db/migrate.js';
import type { Job } from './jobs/scheduler.js';
import { VIDEO_EMBED_ORIGINS } from './content/video.js';
import { createMediaStorage } from './modules/media/media.storage.js';
import { UPLOAD_LIMIT_CEILING_MB } from './modules/media/media.settings.js';
import { createPagesRepository } from './modules/pages/pages.repository.js';
import { createPagesService } from './modules/pages/pages.service.js';
import { createRedirectsRepository } from './modules/redirects/redirects.repository.js';
import { createRedirectsService } from './modules/redirects/redirects.service.js';
import { createRevisionsRepository } from './modules/revisions/revisions.repository.js';
import { createSettingsRepository } from './modules/settings/settings.repository.js';
import { createSettingsService } from './modules/settings/settings.service.js';
import { createSiteSettingsService } from './modules/settings/site-settings.service.js';
import { siteLanguage, siteName } from './modules/settings/site.settings.js';
import { registerSetupGate, setupRoutes } from './modules/setup/setup.routes.js';
import { createSetupService } from './modules/setup/setup.service.js';
import { createStarterContentInstaller } from './modules/setup/starter/install.js';
import type { StarterContentInstaller } from './modules/setup/starter-content.js';
import { createSpacesRepository } from './modules/spaces/spaces.repository.js';
import { createCountryLookup, type CountryLookup } from './modules/stats/geoip.js';
import { registerStatsCollector } from './modules/stats/stats.hooks.js';
import { createStatsRepository } from './modules/stats/stats.repository.js';
import { createStatsService } from './modules/stats/stats.service.js';
import { createSpacesService } from './modules/spaces/spaces.service.js';
import { createSystemRepository } from './modules/system/system.repository.js';
import { systemRoutes } from './modules/system/system.routes.js';
import { createSystemService } from './modules/system/system.service.js';
import { createAccountService } from './modules/users/account.service.js';
import { createInvitesRepository } from './modules/users/invites.repository.js';
import { inviteRoutes } from './modules/users/invite.routes.js';
import { createUsersService } from './modules/users/users.service.js';
import { createUsersRepository } from './modules/users/users.repository.js';
import { createAssetResolver } from './shared/assets.js';
import { randomToken } from './shared/crypto.js';
import { createSecretBox } from './shared/secret-box.js';
import { registerErrorHandling } from './shared/error-handler.js';
import { AppError } from './shared/errors.js';
import { APP_VERSION, ASSETS_DIR, VIEWS_DIR } from './shared/paths.js';
import { systemClock, type Clock } from './shared/time.js';
import { createLocalsFactory, registerViewContext } from './shared/view-context.js';
import { serverHighlighter } from './content/highlight.server.js';
import { renderLabels } from './content/labels.js';
import { createSearchRepository } from './modules/search/search.repository.js';
import { createSearchService } from './modules/search/search.service.js';
import { createTagsRepository } from './modules/tags/tags.repository.js';
import { createTagsService } from './modules/tags/tags.service.js';
import { feedsRoutes } from './web/feeds.routes.js';
import { mediaFileRoutes } from './web/media-files.routes.js';
import { createPublicService } from './web/public.service.js';
import { publicRoutes } from './web/public.routes.js';

/** The default limit for JSON API routes, per IP. */
export const API_RATE_LIMIT = { max: 300, timeWindow: '1 minute' } as const;

export interface AppDeps {
  config: Config;
  db: Db;
  clock?: Clock;
  installStarterContent?: StarterContentInstaller;
  /** How mail is sent; tests pass an outbox. */
  mailTransport?: TransportFactory;
  /** Requests to other sites (video titles and thumbnails, update check); tests pass a fake. */
  webFetch?: WebFetch;
  /**
   * Ends the process so it starts again (Docker restarts it), e.g. to apply
   * a restore. Without it, a restore waits for the next manual restart.
   */
  requestRestart?: (() => void) | undefined;
  /** Visitor countries; tests pass a fake instead of the database file. */
  countryLookup?: CountryLookup;
}

declare module 'fastify' {
  interface FastifyInstance {
    /** Work the scheduler runs every minute (see jobs/scheduler.ts). */
    backgroundJobs: readonly Job[];
  }
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config, db } = deps;
  const clock = deps.clock ?? systemClock;
  // Outside production a missing secret is replaced per run; config.ts makes
  // it mandatory in production.
  const cookieSecret = config.appSecret ?? randomToken();
  const setupToken = config.setupToken ?? randomToken(24);

  const app = Fastify({
    logger: config.env === 'test' ? false : { level: config.logLevel },
    trustProxy: config.trustProxy,
    // Rejects oversized JSON bodies early. Uploads have their own, larger limit.
    bodyLimit: 2 * 1024 * 1024,
  });

  // --- Services -----------------------------------------------------------
  const settings = createSettingsService(createSettingsRepository(db), clock);
  const brandDir = path.join(config.dataDir, 'brand');
  const appearance = createAppearanceService({ settings, images: createBrandImages(brandDir) });
  const users = createUsersRepository(db);
  const auth = createAuthService({ repository: createAuthRepository(db), users, clock });
  const spacesRepository = createSpacesRepository(db);
  const pagesRepository = createPagesRepository(db);
  const redirects = createRedirectsService({
    repository: createRedirectsRepository(db),
    spaces: spacesRepository,
    pages: pagesRepository,
    clock,
  });
  const spaces = createSpacesService({ repository: spacesRepository, redirects, clock });
  const media = createMediaService({
    repository: createMediaRepository(db),
    storage: createMediaStorage(config.mediaDir),
    clock,
    warn: (message, error) => {
      app.log.warn({ err: error }, message);
    },
  });
  const webFetch: WebFetch = deps.webFetch ?? ((url, init) => fetch(url, init));
  const backups = createBackupsService({
    db,
    repository: createBackupsRepository(db),
    settings,
    dataDir: config.dataDir,
    backupDir: config.backupDir,
    version: APP_VERSION,
    maxSchema: latestSchemaVersion(),
    autoByDefault: config.autoBackups,
    clock,
    warn: (message, error) => {
      app.log.warn({ err: error }, message);
    },
  });
  const updates = createUpdatesService({ settings, fetch: webFetch, version: APP_VERSION, clock });
  const updater = createUpdaterService({ dataDir: config.dataDir, version: APP_VERSION, clock });
  const videos = createVideoLookup({
    media,
    fetch: webFetch,
    warn: (message, error) => {
      app.log.warn({ err: error }, message);
    },
  });
  const pages = createPagesService({
    db,
    repository: pagesRepository,
    spaces: spacesRepository,
    revisions: createRevisionsRepository(db),
    redirects,
    renderLabels: () => renderLabels(settings.get(siteLanguage)),
    highlight: serverHighlighter(),
    trackMedia: (pageId, use) => {
      media.trackPage(pageId, use);
    },
    mediaExists: (filename) => media.exists(filename),
    clock,
  });
  const publicSite = createPublicService({
    spaces: spacesRepository,
    pages: pagesRepository,
    redirects,
    clock,
  });
  const search = createSearchService({
    repository: createSearchRepository(db),
    publicSite,
    clock,
  });
  const tags = createTagsService({ repository: createTagsRepository(db), publicSite });
  const setup = createSetupService({
    db,
    settings,
    users,
    appearance,
    installStarterContent:
      deps.installStarterContent ?? createStarterContentInstaller({ spaces, pages }),
    setupToken,
    clock,
  });
  const account = createAccountService({ users, clock });
  const email = createEmailService({
    settings,
    secrets: createSecretBox(cookieSecret, 'smtp'),
    transport: deps.mailTransport ?? smtpTransport,
    siteName: () => settings.get(siteName),
  });
  const people = createUsersService({
    db,
    users,
    invites: createInvitesRepository(db),
    auth,
    clock,
  });
  const system = createSystemService({
    repository: createSystemRepository(db),
    version: APP_VERSION,
    dataDir: config.dataDir,
    backupDir: config.backupDir,
    databaseFile: config.databaseFile,
    onDatabaseError: (error) => {
      app.log.error({ err: error }, 'health check: database is not responding');
    },
  });
  const portability = createPortabilityRepository(db);
  const siteExporter = createSiteExporter({
    settings,
    spaces,
    pages,
    tags,
    media,
    repository: portability,
    mediaDir: config.mediaDir,
    brandDir,
    version: APP_VERSION,
    clock,
  });
  const siteImporter = createSiteImporter({
    db,
    settings,
    appearance,
    spaces,
    pages,
    tags,
    media,
    repository: portability,
    clock,
    warn: (message, error) => {
      app.log.warn({ err: error }, message);
    },
  });
  const stats = createStatsService({
    repository: createStatsRepository(db),
    settings,
    country:
      deps.countryLookup ??
      createCountryLookup(config.geoipFile, (message) => {
        app.log.warn(message);
      }),
    clock,
  });
  const dashboard = createDashboardService({
    repository: createDashboardRepository(db),
    hasLogo: () => appearance.hasLogo(),
    notices: () => ({
      update: updates.available()?.version ?? null,
      backupsOverdue: backups.overdue(),
      lowDisk: system.lowDisk(),
    }),
  });
  app.decorate('backgroundJobs', [
    { name: 'backups', run: () => backups.runScheduled() },
    { name: 'update-check', run: () => updates.runScheduled() },
    {
      name: 'cleanup',
      run: () => {
        auth.deleteExpiredSessions();
      },
    },
    {
      name: 'stats',
      run: () => {
        stats.runScheduled();
      },
    },
  ] satisfies Job[]);
  const locals = createLocalsFactory({
    settings,
    appearance,
    asset: createAssetResolver(ASSETS_DIR, config.isProduction),
    publicUrl: config.publicUrl,
  });

  // --- Plugins ------------------------------------------------------------
  // Must come before @fastify/view, which otherwise defines `reply.locals` itself.
  registerViewContext(app, locals);
  await app.register(fastifyCookie, { secret: cookieSecret });
  await app.register(fastifyFormbody);
  // Upload routes read files with request.parts() and set their own, lower limit.
  await app.register(fastifyMultipart, {
    limits: { fileSize: UPLOAD_LIMIT_CEILING_MB * 1024 * 1024, files: 20, fields: 10 },
  });
  // Every JSON API route gets a per-IP limit unless it sets a stricter one.
  // Autosave and live statistics stay far below it; a script hammering the
  // API doesn't. Registered before the rate-limit plugin, whose own onRoute
  // hook reads this config.
  app.addHook('onRoute', (route) => {
    if (!/^\/(admin\/)?api\//.test(route.url)) return;
    const config = (route.config ?? {}) as { rateLimit?: unknown };
    if (config.rateLimit === undefined) route.config = { ...config, rateLimit: API_RATE_LIMIT };
  });
  await app.register(fastifyRateLimit, {
    global: false,
    errorResponseBuilder: () => new AppError('RATE_LIMITED', 'errors.rateLimited.message'),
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
        // Video players, which load only when a reader presses play.
        frameSrc: ["'self'", ...VIDEO_EMBED_ORIGINS],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
        // Only when the site is served over HTTPS. On an http:// site (an
        // IP address, before a domain is added) the browser would move every
        // stylesheet, script and form to an https:// address that doesn't exist.
        upgradeInsecureRequests: config.publicUrl?.startsWith('https://') ? [] : null,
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
  if (existsSync(ASSETS_DIR)) {
    await app.register(fastifyStatic, {
      root: ASSETS_DIR,
      prefix: '/assets/',
      // File names contain a content hash, so they never change.
      immutable: true,
      maxAge: '365d',
    });
  } else if (config.env !== 'test') {
    app.log.warn('Client assets are not built yet. Run "npm run build:client".');
  }

  // --- Hooks (order matters: setup gate, then session, then CSRF) ----------
  registerErrorHandling(app, locals);
  registerSetupGate(app, setup);
  registerSession(app, { auth, publicUrl: config.publicUrl });
  registerStatsCollector(app, stats);

  // --- Routes -------------------------------------------------------------
  await app.register(systemRoutes(system));
  await app.register(appearanceRoutes({ appearance, brandDir }));
  await app.register(setupRoutes({ setup, auth }));
  await app.register(authRoutes({ auth, email, publicUrl: config.publicUrl }));
  await app.register(inviteRoutes({ users: people, auth }));
  await app.register(
    adminRoutes({
      auth,
      account,
      dashboard,
      spaces,
      pages,
      tags,
      media,
      videos,
      settings,
      publicSite,
      users: people,
      email,
      siteSettings: createSiteSettingsService(settings),
      appearance,
      backups,
      updates,
      updater,
      system,
      siteExporter,
      siteImporter,
      stats,
      dataDir: config.dataDir,
      requestRestart: deps.requestRestart,
      publicUrl: config.publicUrl,
      clock,
    }),
    {
      prefix: '/admin',
    },
  );
  // Uploaded images, only for people allowed to see them.
  await app.register(mediaFileRoutes({ media, publicSite, dir: config.mediaDir }));
  await app.register(feedsRoutes({ publicSite, settings, publicUrl: config.publicUrl }));
  // Last: its /:space routes catch whatever the routes above don't.
  await app.register(publicRoutes({ publicSite, search, tags, settings, stats }));

  if (!setup.isComplete() && !config.setupToken && config.env !== 'test') {
    // Printed as plain text too: people read this in `docker compose logs`,
    // where a JSON log line is easy to miss.
    const link = `${config.publicUrl ?? `http://localhost:${config.port}`}/setup?token=${setupToken}`;
    app.log.warn({ setupLink: link }, 'site is not set up yet');
    console.warn(`\n  To set up your site, open this link in your browser:\n\n    ${link}\n`);
  }

  return app;
}
