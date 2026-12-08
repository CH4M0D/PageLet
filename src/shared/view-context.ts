/**
 * Data every template can use, set once per request as `reply.locals`:
 * the translator, current user, CSRF token, asset URLs, site name and theme.
 * Routes then pass only page-specific data to `reply.view()`.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { navFor, type NavItem } from '../admin/nav.js';
import { createTranslator, type Locale, type Translate } from '../i18n/index.js';
import type { AppearanceService, Brand } from '../modules/appearance/appearance.service.js';
import type { FooterLink, HomeLayout } from '../modules/appearance/appearance.settings.js';
import type { AuthContext } from '../modules/auth/auth.service.js';
import type { SettingsService } from '../modules/settings/settings.service.js';
import { hideFromSearchEngines, showPoweredBy } from '../modules/settings/seo.settings.js';
import { siteLanguage, siteName, siteTimeZone } from '../modules/settings/site.settings.js';
import type { AssetResolver } from './assets.js';
import { CSRF_FIELD } from './csrf.js';
import { wantsJson } from './error-handler.js';
import { takeFlash } from './flash.js';

export interface ViewLocals {
  t: Translate;
  lang: Locale;
  siteName: string;
  user: AuthContext['user'] | null;
  csrfField: string;
  csrfToken: string;
  asset: AssetResolver;
  themeCssUrl: string;
  /** Value for <html data-theme>, or '' to follow the device. */
  theme: '' | 'light' | 'dark';
  flash: string | undefined;
  path: string;
  /** Scheme and host of the site ("https://docs.example.com"), for absolute links. */
  origin: string;
  /** Search engines are asked not to index the site. */
  noindex: boolean;
  /** Show "Powered by PageLet" in the public footer. */
  poweredBy: boolean;
  /** Admin sections this user may open; empty when signed out. */
  nav: NavItem[];
  /** A public date ("3 Dec 2026") in the site's language and time zone. */
  formatDate: (ms: number) => string;
  /** The chosen font pairing's stylesheet. */
  fontsCssUrl: string;
  /** The Appearance screen's custom CSS (public site only), or null. */
  customCssUrl: string | null;
  brand: Brand;
  footer: { text: string; links: FooterLink[] };
  homeLayout: HomeLayout;
}

declare module 'fastify' {
  interface FastifyReply {
    locals: ViewLocals | undefined;
  }
}

export interface ViewContextDeps {
  settings: SettingsService;
  appearance: AppearanceService;
  asset: AssetResolver;
  /** PUBLIC_URL, when set; otherwise links use the address the request came to. */
  publicUrl?: string | undefined;
}

/**
 * The site's own address for absolute links (canonical URLs, sitemap, RSS).
 * PUBLIC_URL wins; otherwise the request's scheme and host, which honour
 * X-Forwarded-* only when TRUST_PROXY is on.
 */
export function siteOrigin(request: FastifyRequest, publicUrl: string | undefined): string {
  return publicUrl ?? `${request.protocol}://${request.host}`;
}

export type LocalsFactory = (request: FastifyRequest, reply: FastifyReply) => ViewLocals;

export function createLocalsFactory(deps: ViewContextDeps): LocalsFactory {
  const translators = new Map<Locale, Translate>();
  const dateFormats = new Map<string, Intl.DateTimeFormat>();
  const dateFormat = (lang: Locale, timeZone: string): Intl.DateTimeFormat => {
    const key = `${lang} ${timeZone}`;
    let format = dateFormats.get(key);
    if (!format) {
      format = new Intl.DateTimeFormat(lang, { dateStyle: 'medium', timeZone });
      dateFormats.set(key, format);
    }
    return format;
  };
  const translatorFor = (locale: Locale): Translate => {
    let t = translators.get(locale);
    if (!t) {
      t = createTranslator(locale);
      translators.set(locale, t);
    }
    return t;
  };

  return (request, reply) => {
    const lang = deps.settings.get(siteLanguage);
    const theme = deps.appearance.defaultTheme();
    const flashKey = request.method === 'GET' ? takeFlash(request, reply) : undefined;
    const t = translatorFor(lang);
    const dates = dateFormat(lang, deps.settings.get(siteTimeZone));
    const look = deps.appearance.look();
    return {
      t,
      lang,
      siteName: deps.settings.get(siteName),
      user: request.auth?.user ?? null,
      csrfField: CSRF_FIELD,
      csrfToken: request.csrfToken,
      asset: deps.asset,
      themeCssUrl: deps.appearance.themeCssUrl(),
      theme: theme === 'system' ? '' : theme,
      flash: flashKey && t(flashKey),
      path: request.url.split('?')[0] ?? '/',
      origin: siteOrigin(request, deps.publicUrl),
      noindex: deps.settings.get(hideFromSearchEngines),
      poweredBy: deps.settings.get(showPoweredBy),
      nav: request.auth ? navFor(request.auth.user.role) : [],
      formatDate: (ms) => dates.format(ms),
      fontsCssUrl: deps.asset(`fonts-${look.fonts}.css`),
      customCssUrl: deps.appearance.customCssUrl(),
      brand: deps.appearance.brand(),
      footer: { text: look.footerText, links: look.footerLinks },
      homeLayout: look.home,
    };
  };
}

export function registerViewContext(app: FastifyInstance, factory: LocalsFactory): void {
  app.decorateReply('locals', undefined);
  // preHandler, not onRequest: it must run after the session hook and after
  // body parsing, and only for requests that reached a route. JSON endpoints
  // (like /healthz) don't render templates, so they skip it entirely.
  app.addHook('preHandler', async (request, reply) => {
    if (!wantsJson(request)) reply.locals = factory(request, reply);
  });
}
