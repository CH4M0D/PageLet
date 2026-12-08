/**
 * The site's look: accent colour, theme, fonts, home page layout, footer,
 * custom CSS, logo and favicon.
 *
 * Customisations are served as separate stylesheets rather than an inline
 * <style> tag. That keeps the Content Security Policy strict (no inline
 * styles allowed) and means user-provided CSS can never "break out" of a
 * style element into the page's HTML:
 *  - /theme.css   the accent colours; used by the admin and the public site
 *  - /custom.css  the "Advanced" custom CSS; public site only, so a mistake
 *                 there can never lock anyone out of the admin
 */
import { createHash } from 'node:crypto';
import { safeUrl } from '../../content/urls.js';
import { accentFor } from '../../shared/color.js';
import { badRequest } from '../../shared/errors.js';
import type { Actor, Theme } from '../../shared/types.js';
import { assertCan } from '../auth/permissions.js';
import { showPoweredBy } from '../settings/seo.settings.js';
import type { SettingsService } from '../settings/settings.service.js';
import {
  accentColor,
  customCss,
  defaultTheme,
  faviconImages,
  fontPairing,
  footerLinks,
  footerText,
  homeLayout,
  logoImage,
  showSiteName,
  type FontPairing,
  type FooterLink,
  type HomeLayout,
  type StoredImage,
} from './appearance.settings.js';
import type { BrandImages } from './brand-images.js';

/** Everything on the Appearance form (the logo and favicon have their own forms). */
export interface Look {
  accent: string;
  theme: Theme;
  fonts: FontPairing;
  home: HomeLayout;
  showName: boolean;
  footerText: string;
  footerLinks: FooterLink[];
  /** The "Powered by PageLet" line in the footer. */
  poweredBy: boolean;
  customCss: string;
}

export interface Brand {
  logo: (StoredImage & { url: string }) | null;
  favicon: { small: string; large: string } | null;
  showName: boolean;
}

export interface AppearanceService {
  /** URL of the accent stylesheet, versioned so browsers can cache it forever. */
  themeCssUrl(): string;
  themeCss(): string;
  /** URL of the custom CSS, or null when there is none. */
  customCssUrl(): string | null;
  customCss(): string;
  /** Accent and custom CSS for a look that isn't saved yet (the live preview). */
  cssFor(look: Pick<Look, 'accent' | 'customCss'>): string;
  defaultTheme(): Theme;
  look(): Look;
  brand(): Brand;
  hasLogo(): boolean;
  /** Used by setup, before anyone is signed in. */
  saveLook(accent: string, theme: Theme): void;
  save(actor: Actor, look: Look): void;
  setLogo(actor: Actor, data: Buffer): Promise<void>;
  removeLogo(actor: Actor): Promise<void>;
  setFavicon(actor: Actor, data: Buffer): Promise<void>;
  removeFavicon(actor: Actor): Promise<void>;
}

export const BRAND_URL = '/media/brand';

const versioned = (path: string, css: string): string =>
  `${path}?v=${createHash('sha256').update(css).digest('hex').slice(0, 12)}`;

function accentCss(picked: string): string {
  const accent = accentFor(picked);
  return (
    ':root {\n' +
    `  --c-accent: light-dark(${accent.light}, ${accent.dark});\n` +
    `  --c-accent-contrast: light-dark(${accent.lightContrast}, ${accent.darkContrast});\n` +
    '}\n'
  );
}

/** Footer links must be http(s), mailto or a path on this site. */
export function checkFooterLinks(links: FooterLink[]): FooterLink[] {
  return links.map((link) => {
    const url = safeUrl(link.url, 'link');
    if (!url || url.startsWith('#') || url.startsWith('.')) {
      throw badRequest('appearance.errors.badLink', { params: { label: link.label } });
    }
    return { label: link.label, url };
  });
}

export function createAppearanceService(deps: {
  settings: SettingsService;
  images: BrandImages;
}): AppearanceService {
  const { settings, images } = deps;
  let cached: { theme: string; themeUrl: string; custom: string; customUrl: string } | undefined;

  const build = () => {
    if (cached) return cached;
    const theme = accentCss(settings.get(accentColor));
    const custom = settings.get(customCss);
    cached = {
      theme,
      themeUrl: versioned('/theme.css', theme),
      custom,
      customUrl: versioned('/custom.css', custom),
    };
    return cached;
  };

  const look = (): Look => ({
    accent: settings.get(accentColor),
    theme: settings.get(defaultTheme),
    fonts: settings.get(fontPairing),
    home: settings.get(homeLayout),
    showName: settings.get(showSiteName),
    footerText: settings.get(footerText),
    footerLinks: settings.get(footerLinks),
    poweredBy: settings.get(showPoweredBy),
    customCss: settings.get(customCss),
  });

  return {
    themeCss: () => build().theme,
    themeCssUrl: () => build().themeUrl,
    customCss: () => build().custom,
    customCssUrl: () => (build().custom.trim() === '' ? null : build().customUrl),
    cssFor: (draft) => `${accentCss(draft.accent)}\n${draft.customCss}\n`,
    defaultTheme: () => settings.get(defaultTheme),
    look,

    brand() {
      const logo = settings.get(logoImage);
      return {
        logo: logo && { ...logo, url: `${BRAND_URL}/${logo.file}` },
        favicon: settings.get(faviconImages),
        showName: settings.get(showSiteName),
      };
    },

    hasLogo: () => settings.get(logoImage) !== null,

    saveLook(accent, theme) {
      settings.set(accentColor, accent);
      settings.set(defaultTheme, theme);
      cached = undefined;
    },

    save(actor, input) {
      assertCan(actor, 'appearance.manage');
      const links = checkFooterLinks(input.footerLinks);
      settings.set(accentColor, input.accent);
      settings.set(defaultTheme, input.theme);
      settings.set(fontPairing, input.fonts);
      settings.set(homeLayout, input.home);
      // Without a logo the name is the only thing in the header, so it stays.
      settings.set(showSiteName, input.showName || settings.get(logoImage) === null);
      settings.set(footerText, input.footerText);
      settings.set(footerLinks, links);
      settings.set(showPoweredBy, input.poweredBy);
      settings.set(customCss, input.customCss);
      cached = undefined;
    },

    async setLogo(actor, data) {
      assertCan(actor, 'appearance.manage');
      const previous = settings.get(logoImage);
      settings.set(logoImage, await images.saveLogo(data));
      if (previous) await images.remove(previous.file);
    },

    async removeLogo(actor) {
      assertCan(actor, 'appearance.manage');
      const previous = settings.get(logoImage);
      settings.set(logoImage, null);
      // A logo that already says the name would leave the header empty.
      settings.set(showSiteName, true);
      if (previous) await images.remove(previous.file);
    },

    async setFavicon(actor, data) {
      assertCan(actor, 'appearance.manage');
      const previous = settings.get(faviconImages);
      settings.set(faviconImages, await images.saveFavicon(data));
      if (previous) await images.remove(previous.small, previous.large);
    },

    async removeFavicon(actor) {
      assertCan(actor, 'appearance.manage');
      const previous = settings.get(faviconImages);
      settings.set(faviconImages, null);
      if (previous) await images.remove(previous.small, previous.large);
    },
  };
}
