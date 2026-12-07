/**
 * Appearance settings owned by this module. The admin Appearance screen
 * edits these; setup sets the first accent and theme.
 */
import { z } from 'zod';
import { DEFAULT_ACCENT } from '../../shared/color.js';
import { THEMES, type Theme } from '../../shared/types.js';
import { defineSetting } from '../settings/settings.service.js';

export const hexColor = z
  .string()
  .regex(/^#[0-9a-f]{6}$/i)
  .transform((value) => value.toLowerCase());

/** The colour the user picked (before any readability adjustment). */
export const accentColor = defineSetting('appearance.accent', hexColor, DEFAULT_ACCENT);

export const defaultTheme = defineSetting<Theme>('appearance.theme', z.enum(THEMES), 'system');

/** Bundled font pairings (PLAN.md 5.3). Each has a stylesheet fonts-<id>.css. */
export const FONT_PAIRINGS = ['hyperlegible', 'plex', 'classic', 'system'] as const;
export type FontPairing = (typeof FONT_PAIRINGS)[number];
export const fontPairing = defineSetting<FontPairing>(
  'appearance.fonts',
  z.enum(FONT_PAIRINGS),
  'hyperlegible',
);

/** What the home page shows. */
export const HOME_LAYOUTS = ['overview', 'spaces', 'latest'] as const;
export type HomeLayout = (typeof HOME_LAYOUTS)[number];
export const homeLayout = defineSetting<HomeLayout>(
  'appearance.home',
  z.enum(HOME_LAYOUTS),
  'overview',
);

export const FOOTER_TEXT_MAX = 300;
export const FOOTER_LINKS_MAX = 6;
export const CUSTOM_CSS_MAX = 20_000;

export interface FooterLink {
  label: string;
  url: string;
}

export const footerText = defineSetting(
  'appearance.footerText',
  z.string().max(FOOTER_TEXT_MAX),
  '',
);

export const footerLinks = defineSetting<FooterLink[]>(
  'appearance.footerLinks',
  z
    .array(z.object({ label: z.string().min(1).max(60), url: z.string().min(1).max(500) }))
    .max(FOOTER_LINKS_MAX),
  [],
);

/** Appended to /theme.css. Served as a stylesheet, never inside the HTML. */
export const customCss = defineSetting('appearance.customCss', z.string().max(CUSTOM_CSS_MAX), '');

/** Show the site name beside the logo (off for logos that already contain it). */
export const showSiteName = defineSetting('appearance.showName', z.boolean(), true);

const storedImage = z.object({
  file: z.string().regex(/^[a-z0-9-]+\.(png|jpg|webp|gif)$/),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});
export type StoredImage = z.infer<typeof storedImage>;

export const logoImage = defineSetting<StoredImage | null>(
  'appearance.logo',
  storedImage.nullable(),
  null,
);

/** A 32 px icon for tabs and a 180 px one for phone home screens. */
export const faviconImages = defineSetting<{ small: string; large: string } | null>(
  'appearance.favicon',
  z
    .object({
      small: z.string().regex(/^[a-z0-9-]+\.png$/),
      large: z.string().regex(/^[a-z0-9-]+\.png$/),
    })
    .nullable(),
  null,
);
