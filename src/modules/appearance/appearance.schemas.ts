/**
 * The Appearance form. It arrives as a plain HTML form (saving) or as the
 * same fields in JSON (the live preview), so both go through one schema.
 */
import { z } from 'zod';
import { THEMES } from '../../shared/types.js';
import { siteNameField } from '../settings/settings.schemas.js';
import {
  CUSTOM_CSS_MAX,
  FONT_PAIRINGS,
  FOOTER_LINKS_MAX,
  FOOTER_TEXT_MAX,
  HOME_LAYOUTS,
} from './appearance.settings.js';

export const LINK_ROWS = FOOTER_LINKS_MAX;

const text = (max: number) => z.string().trim().max(max, 'validation.tooLong').default('');

const linkFields = Object.fromEntries(
  Array.from({ length: LINK_ROWS }, (_, i) => [
    [`linkLabel${String(i)}`, text(60)],
    [`linkUrl${String(i)}`, text(500)],
  ]).flat(),
) as Record<string, ReturnType<typeof text>>;

export const appearanceForm = z
  .object({
    siteName: siteNameField,
    accent: z.string(),
    customAccent: z.string().optional(),
    theme: z.enum(THEMES, 'validation.invalidChoice'),
    fonts: z.enum(FONT_PAIRINGS, 'validation.invalidChoice'),
    home: z.enum(HOME_LAYOUTS, 'validation.invalidChoice'),
    // A checkbox: present only when ticked. The preview sends booleans.
    showName: z
      .union([z.string(), z.boolean()])
      .optional()
      .transform((value) => value === true || typeof value === 'string'),
    footerText: text(FOOTER_TEXT_MAX),
    poweredBy: z
      .union([z.string(), z.boolean()])
      .optional()
      .transform((value) => value === true || typeof value === 'string'),
    // Windows line endings count once, like the browser's own maxlength.
    customCss: z
      .string()
      .default('')
      .transform((value) => value.replace(/\r\n/g, '\n'))
      .pipe(z.string().max(CUSTOM_CSS_MAX, 'validation.tooLong')),
    ...linkFields,
  })
  .transform((form, ctx) => {
    const accent = (form.accent === 'custom' ? (form.customAccent ?? '') : form.accent)
      .trim()
      .toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(accent)) {
      ctx.addIssue({ code: 'custom', path: ['accent'], message: 'validation.invalidColor' });
    }
    const values = form as Record<string, unknown>;
    const footerLinks: { label: string; url: string }[] = [];
    for (let i = 0; i < LINK_ROWS; i++) {
      const field = (key: string): string => {
        const value = values[key];
        return typeof value === 'string' ? value : '';
      };
      const label = field(`linkLabel${String(i)}`);
      const url = field(`linkUrl${String(i)}`);
      if (label === '' && url === '') continue;
      if (label === '' || url === '') {
        ctx.addIssue({
          code: 'custom',
          path: [label === '' ? `linkLabel${String(i)}` : `linkUrl${String(i)}`],
          message: 'validation.required',
        });
        continue;
      }
      footerLinks.push({ label, url });
    }
    return {
      siteName: form.siteName,
      look: {
        accent,
        theme: form.theme,
        fonts: form.fonts,
        home: form.home,
        showName: form.showName,
        footerText: form.footerText,
        footerLinks,
        poweredBy: form.poweredBy,
        customCss: form.customCss,
      },
    };
  });

export type AppearanceInput = z.infer<typeof appearanceForm>;

export const previewQuery = z.object({
  view: z.enum(['home', 'page']).catch('home'),
  scheme: z.enum(['light', 'dark', '']).catch(''),
});
