/**
 * The Appearance screen (/admin/appearance): colours, fonts, theme, home
 * page, footer, custom CSS, logo and favicon. Owners and admins only.
 *
 * Live preview: while the form changes, its script sends the values to
 * /admin/api/appearance/preview, which keeps them as this session's draft
 * (in memory, never saved). The preview frame then reloads
 * /admin/appearance/preview, which draws the public site with the draft.
 * Without JavaScript there is no preview, and the form still saves.
 */
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import type { z } from 'zod';
import { ACCENT_PRESETS, accentFor } from '../../shared/color.js';
import { AppError, forbidden } from '../../shared/errors.js';
import { setFlash } from '../../shared/flash.js';
import { fieldErrors, keepValues, type FieldErrors } from '../../shared/forms.js';
import { readUploads } from '../../shared/uploads.js';
import { HOME_LATEST, pageHref, type PublicService } from '../../web/public.service.js';
import { can } from '../auth/permissions.js';
import { currentUser } from '../auth/session.js';
import type { SettingsService } from '../settings/settings.service.js';
import type { SiteSettingsService } from '../settings/site-settings.service.js';
import { siteDescription, siteLanguage } from '../settings/site.settings.js';
import { createTranslator } from '../../i18n/index.js';
import type { TagsService } from '../tags/tags.service.js';
import { checkFooterLinks, type AppearanceService, type Look } from './appearance.service.js';
import { appearanceForm, LINK_ROWS, previewQuery } from './appearance.schemas.js';
import { FONT_PAIRINGS, HOME_LAYOUTS } from './appearance.settings.js';

/** Logos and favicons are small; this is plenty for a large PNG. */
const BRAND_MAX_BYTES = 5 * 1024 * 1024;
/** Drafts kept for live previews, one per signed-in session. */
const MAX_DRAFTS = 200;
const LATEST_FOR_PREVIEW = 1;

interface Draft {
  siteName: string;
  look: Look;
}

type ImageKind = 'logo' | 'favicon';

export function appearanceAdminRoutes(deps: {
  appearance: AppearanceService;
  siteSettings: SiteSettingsService;
  settings: SettingsService;
  publicSite: PublicService;
  tags: TagsService;
}): FastifyPluginAsync {
  const { appearance } = deps;
  const drafts = new Map<number, Draft>();

  const manager = (request: FastifyRequest) => {
    const user = currentUser(request);
    if (!can(user.role, 'appearance.manage')) throw forbidden();
    return user;
  };

  const savedValues = (): Record<string, string> => {
    const look = appearance.look();
    const preset = ACCENT_PRESETS.some((p) => p.light === look.accent);
    const values: Record<string, string> = {
      siteName: deps.siteSettings.general().name,
      accent: preset ? look.accent : 'custom',
      customAccent: look.accent,
      theme: look.theme,
      fonts: look.fonts,
      home: look.home,
      footerText: look.footerText,
      customCss: look.customCss,
    };
    if (look.showName) values.showName = 'on';
    if (look.poweredBy) values.poweredBy = 'on';
    look.footerLinks.forEach((link, i) => {
      values[`linkLabel${String(i)}`] = link.label;
      values[`linkUrl${String(i)}`] = link.url;
    });
    return values;
  };

  const render = (
    request: FastifyRequest,
    reply: FastifyReply,
    state: {
      values?: Record<string, string>;
      errors?: FieldErrors;
      imageError?: { kind: ImageKind; message: string };
    } = {},
  ) => {
    manager(request);
    const values = state.values ?? savedValues();
    const accent = /^#[0-9a-f]{6}$/i.test(values.customAccent ?? '')
      ? accentFor(values.accent === 'custom' ? (values.customAccent ?? '') : (values.accent ?? ''))
      : undefined;
    const failed = state.errors !== undefined || state.imageError !== undefined;
    return reply.status(failed ? 400 : 200).view('admin/appearance.eta', {
      values,
      errors: state.errors ?? {},
      imageError: state.imageError ?? null,
      presets: ACCENT_PRESETS,
      fontPairings: FONT_PAIRINGS,
      homeLayouts: HOME_LAYOUTS,
      linkRows: LINK_ROWS,
      adjusted: accent?.adjusted ?? false,
      brandInfo: appearance.brand(),
      wide: true,
    });
  };

  /** Validates the form; footer links are checked here too, so errors land on the form. */
  const validate = (
    reply: FastifyReply,
    body: unknown,
  ): { data: z.infer<typeof appearanceForm> } | { errors: FieldErrors } => {
    // JSON requests (the live preview) have no view locals; use the site's language.
    const t = reply.locals?.t ?? createTranslator(deps.settings.get(siteLanguage));
    const parsed = appearanceForm.safeParse(body);
    if (!parsed.success) return { errors: fieldErrors(parsed.error, t) };
    try {
      checkFooterLinks(parsed.data.look.footerLinks);
    } catch (error) {
      if (error instanceof AppError) {
        const index = parsed.data.look.footerLinks.findIndex(
          (link) => link.label === error.params?.label,
        );
        return {
          errors: { [`linkUrl${String(Math.max(0, index))}`]: t(error.messageKey, error.params) },
        };
      }
      throw error;
    }
    return { data: parsed.data };
  };

  const remember = (sessionId: number, draft: Draft) => {
    drafts.delete(sessionId);
    drafts.set(sessionId, draft);
    // Oldest first: forget the drafts of sessions that stopped previewing.
    while (drafts.size > MAX_DRAFTS) {
      const oldest = drafts.keys().next().value;
      if (oldest === undefined) break;
      drafts.delete(oldest);
    }
  };

  const draftFor = (request: FastifyRequest): Draft => {
    const sessionId = request.auth?.session.id;
    const draft = sessionId === undefined ? undefined : drafts.get(sessionId);
    return draft ?? { siteName: deps.siteSettings.general().name, look: appearance.look() };
  };

  const uploadImage = async (request: FastifyRequest, reply: FastifyReply, kind: ImageKind) => {
    const actor = manager(request);
    try {
      const { files } = await readUploads(request, { maxBytes: BRAND_MAX_BYTES, maxFiles: 1 });
      const file = files[0];
      if (!file) throw new AppError('BAD_REQUEST', 'media.errors.noFile');
      if (kind === 'logo') await appearance.setLogo(actor, file.data);
      else await appearance.setFavicon(actor, file.data);
    } catch (error) {
      const t = reply.locals?.t;
      if (!(error instanceof AppError) || error.code === 'FORBIDDEN' || !t) throw error;
      return render(request, reply, {
        imageError: { kind, message: t(error.messageKey, error.params) },
      });
    }
    setFlash(reply, kind === 'logo' ? 'appearance.logoSaved' : 'appearance.faviconSaved');
    return reply.redirect(`/admin/appearance#${kind}`, 303);
  };

  return async (app) => {
    app.get('/appearance', async (request, reply) => render(request, reply));

    app.post('/appearance', async (request, reply) => {
      const actor = manager(request);
      const result = validate(reply, request.body);
      if ('errors' in result) {
        return render(request, reply, { values: keepValues(request.body), errors: result.errors });
      }
      deps.siteSettings.saveName(actor, result.data.siteName);
      appearance.save(actor, result.data.look);
      const sessionId = request.auth?.session.id;
      if (sessionId !== undefined) drafts.delete(sessionId);
      setFlash(reply, 'appearance.saved');
      return reply.redirect('/admin/appearance', 303);
    });

    app.post(
      '/appearance/logo',
      { config: { multipartForm: true, rateLimit: { max: 30, timeWindow: '1 minute' } } },
      async (request, reply) => uploadImage(request, reply, 'logo'),
    );

    app.post(
      '/appearance/favicon',
      { config: { multipartForm: true, rateLimit: { max: 30, timeWindow: '1 minute' } } },
      async (request, reply) => uploadImage(request, reply, 'favicon'),
    );

    app.post('/appearance/logo/remove', async (request, reply) => {
      await appearance.removeLogo(manager(request));
      setFlash(reply, 'appearance.logoRemoved');
      return reply.redirect('/admin/appearance#logo', 303);
    });

    app.post('/appearance/favicon/remove', async (request, reply) => {
      await appearance.removeFavicon(manager(request));
      setFlash(reply, 'appearance.faviconRemoved');
      return reply.redirect('/admin/appearance#favicon', 303);
    });

    // --- Live preview ------------------------------------------------------

    app.post('/api/appearance/preview', async (request, reply) => {
      manager(request);
      const result = validate(reply, request.body);
      if ('errors' in result) return reply.status(400).send({ ok: false, errors: result.errors });
      const sessionId = request.auth?.session.id;
      if (sessionId !== undefined) {
        remember(sessionId, { siteName: result.data.siteName, look: result.data.look });
      }
      const accent = accentFor(result.data.look.accent);
      return { ok: true, adjusted: accent.adjusted };
    });

    app.get('/appearance/preview.css', async (request, reply) => {
      manager(request);
      return reply
        .type('text/css; charset=utf-8')
        .header('cache-control', 'no-store')
        .send(appearance.cssFor(draftFor(request).look));
    });

    // The public site as visitors would see it with the draft look. Only
    // this page may be shown in a frame, and only by this site.
    app.get('/appearance/preview', async (request, reply) => {
      manager(request);
      const { view, scheme } = previewQuery.parse(request.query);
      const draft = draftFor(request);
      const locals = reply.locals;
      if (!locals) throw new Error('View locals are missing');
      reply.locals = {
        ...locals,
        siteName: draft.siteName,
        themeCssUrl: `/admin/appearance/preview.css?n=${String(Date.now())}`,
        customCssUrl: null,
        fontsCssUrl: locals.asset(`fonts-${draft.look.fonts}.css`),
        theme: scheme || (draft.look.theme === 'system' ? '' : draft.look.theme),
        brand: { ...locals.brand, showName: draft.look.showName || !locals.brand.logo },
        footer: { text: draft.look.footerText, links: draft.look.footerLinks },
        poweredBy: draft.look.poweredBy,
        homeLayout: draft.look.home,
        // Signed-in people get the admin link; visitors wouldn't.
        user: null,
      };
      const csp = reply.getHeader('content-security-policy');
      if (typeof csp === 'string') {
        reply.header(
          'content-security-policy',
          csp.replace("frame-ancestors 'none'", "frame-ancestors 'self'"),
        );
      }
      reply.header('x-frame-options', 'SAMEORIGIN');

      // Exactly what a visitor who isn't signed in gets.
      const reader = { signedIn: false };
      const spaces = deps.publicSite.spaces(reader);
      const common = { spaces, noindex: true, noCanonical: true, appearancePreview: true };
      const latest = deps.publicSite.latest(reader, LATEST_FOR_PREVIEW)[0];
      if (view === 'page' && latest) {
        const [spaceSlug = '', ...slugs] = latest.href.split('/').filter(Boolean);
        const page = deps.publicSite.page(reader, spaceSlug, slugs);
        if (page) {
          return reply.view('web/page.eta', {
            ...page,
            ...common,
            tags: deps.tags.forPage(page.page.id),
            currentSpace: page.space,
            href: (node: { path: string[] }) => pageHref(page.space, node),
          });
        }
      }
      return reply.view('web/home.eta', {
        ...common,
        ...deps.publicSite.home(reader, HOME_LATEST),
        siteDescription: deps.settings.get(siteDescription),
        currentSpace: null,
      });
    });
  };
}
