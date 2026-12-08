/**
 * The signed-in admin area under /admin. Everything registered here goes
 * through `requireUser` first; sign-in pages live in the auth module and
 * stay outside this area.
 *
 * Admin routes are thin: they collect what a page needs from services and
 * render it. Feature modules plug their own pages in here.
 */
import type { FastifyPluginAsync } from 'fastify';
import type { AuthService } from '../modules/auth/auth.service.js';
import { mediaRoutes } from '../modules/media/media.routes.js';
import type { MediaService } from '../modules/media/media.service.js';
import type { VideoLookup } from '../modules/media/video-lookup.js';
import type { SettingsService } from '../modules/settings/settings.service.js';
import { currentUser, requireUser } from '../modules/auth/session.js';
import { editorRoutes } from '../modules/pages/editor.routes.js';
import { historyRoutes } from '../modules/pages/history.routes.js';
import { previewRoutes } from '../modules/pages/preview.routes.js';
import { pagesRoutes } from '../modules/pages/pages.routes.js';
import type { PagesService } from '../modules/pages/pages.service.js';
import { spacesRoutes } from '../modules/spaces/spaces.routes.js';
import type { TagsService } from '../modules/tags/tags.service.js';
import type { SpacesService } from '../modules/spaces/spaces.service.js';
import { accountRoutes } from '../modules/users/account.routes.js';
import { usersRoutes } from '../modules/users/users.routes.js';
import type { UsersService } from '../modules/users/users.service.js';
import type { EmailService } from '../modules/email/email.service.js';
import { settingsRoutes } from '../modules/settings/settings.routes.js';
import { appearanceAdminRoutes } from '../modules/appearance/appearance.admin.routes.js';
import type { AppearanceService } from '../modules/appearance/appearance.service.js';
import type { SiteSettingsService } from '../modules/settings/site-settings.service.js';
import type { AccountService } from '../modules/users/account.service.js';
import { backupsRoutes } from '../modules/backups/backups.routes.js';
import type { BackupsService } from '../modules/backups/backups.service.js';
import { portabilityRoutes } from '../modules/portability/portability.routes.js';
import type { SiteExporter } from '../modules/portability/site-export.js';
import type { SiteImporter } from '../modules/portability/site-import.js';
import { systemAdminRoutes } from '../modules/system/system.admin.routes.js';
import type { SystemService } from '../modules/system/system.service.js';
import type { UpdatesService } from '../modules/system/updates.js';
import type { UpdaterService } from '../modules/system/updater.js';
import type { Clock } from '../shared/time.js';
import type { PublicService } from '../web/public.service.js';
import { can } from '../modules/auth/permissions.js';
import { rangeQuery, statsRoutes, titlesFrom } from '../modules/stats/stats.routes.js';
import { buildStatsView, liveView } from '../modules/stats/stats.view.js';
import type { StatsService } from '../modules/stats/stats.service.js';
import { setFlash } from '../shared/flash.js';
import type { DashboardService } from './dashboard.service.js';

export interface AdminDeps {
  auth: AuthService;
  account: AccountService;
  dashboard: DashboardService;
  spaces: SpacesService;
  pages: PagesService;
  tags: TagsService;
  media: MediaService;
  videos: VideoLookup;
  settings: SettingsService;
  publicSite: PublicService;
  users: UsersService;
  email: EmailService;
  siteSettings: SiteSettingsService;
  appearance: AppearanceService;
  backups: BackupsService;
  updates: UpdatesService;
  updater: UpdaterService;
  system: SystemService;
  siteExporter: SiteExporter;
  siteImporter: SiteImporter;
  stats: StatsService;
  dataDir: string;
  requestRestart: (() => void) | undefined;
  publicUrl: string | undefined;
  clock: Clock;
}

export function adminRoutes(deps: AdminDeps): FastifyPluginAsync {
  return async (app) => {
    app.addHook('preHandler', requireUser);
    // Admin pages show private data: never cache them, never index them.
    app.addHook('onSend', async (_request, reply) => {
      reply.header('cache-control', 'no-store');
      reply.header('x-robots-tag', 'noindex');
    });

    const titleOf = titlesFrom(deps.publicSite);
    // The landing page: notices, then the visitor statistics as tiles.
    app.get('/', async (request, reply) => {
      const { id, role } = currentUser(request);
      const checklist = deps.dashboard.checklist(role);
      const locals = can(role, 'stats.view') && deps.stats.enabled() ? reply.locals : undefined;
      const { range } = rangeQuery.parse(request.query);
      const view = locals && { t: locals.t, locale: locals.lang, titleOf };
      return reply.view('admin/dashboard.eta', {
        notices: deps.dashboard.notices(role),
        checklist,
        doneCount: checklist.filter((item) => item.done).length,
        checklistHidden: deps.dashboard.checklistHidden(id),
        stats: view ? buildStatsView(deps.stats.report(range), view) : null,
        live: view ? liveView(deps.stats.live(), view) : null,
      });
    });

    // Close or reopen "Getting started", for this person only.
    app.post('/checklist', async (request, reply) => {
      const hide = (request.body as Record<string, unknown> | undefined)?.hidden === '1';
      deps.dashboard.setChecklistHidden(currentUser(request).id, hide);
      if (hide) setFlash(reply, 'admin.dashboard.checklistClosed');
      return reply.redirect(hide ? '/admin' : '/admin#checklist-title', 303);
    });

    app.get('/welcome', async (request, reply) =>
      reply.view('admin/welcome.eta', {
        checklist: deps.dashboard.checklist(currentUser(request).role),
      }),
    );

    await app.register(accountRoutes(deps));
    await app.register(spacesRoutes(deps));
    await app.register(pagesRoutes(deps));
    await app.register(editorRoutes(deps));
    await app.register(historyRoutes(deps));
    await app.register(previewRoutes(deps));
    await app.register(mediaRoutes(deps));
    await app.register(usersRoutes(deps));
    await app.register(settingsRoutes(deps));
    await app.register(appearanceAdminRoutes(deps));
    await app.register(backupsRoutes(deps));
    await app.register(systemAdminRoutes(deps));
    await app.register(portabilityRoutes(deps));
    await app.register(statsRoutes(deps));
  };
}
