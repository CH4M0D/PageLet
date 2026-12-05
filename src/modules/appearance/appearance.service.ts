/**
 * Turns appearance settings into CSS.
 *
 * Customisations are served as a separate stylesheet (/theme.css) rather
 * than an inline <style> tag. That keeps the Content Security Policy strict
 * (no inline styles allowed) and means user-provided CSS can never "break
 * out" of a style element into the page's HTML.
 */
import { createHash } from 'node:crypto';
import { accentFor } from '../../shared/color.js';
import type { Theme } from '../../shared/types.js';
import type { SettingsService } from '../settings/settings.service.js';
import { accentColor, defaultTheme } from './appearance.settings.js';

export interface AppearanceService {
  themeCss(): string;
  /** URL of the stylesheet, versioned so browsers can cache it forever. */
  themeCssUrl(): string;
  defaultTheme(): Theme;
  saveLook(accent: string, theme: Theme): void;
}

export function createAppearanceService(settings: SettingsService): AppearanceService {
  let cached: { css: string; url: string } | undefined;

  const build = (): { css: string; url: string } => {
    if (cached) return cached;
    const accent = accentFor(settings.get(accentColor));
    const css =
      ':root {\n' +
      `  --c-accent: light-dark(${accent.light}, ${accent.dark});\n` +
      `  --c-accent-contrast: light-dark(${accent.lightContrast}, ${accent.darkContrast});\n` +
      '}\n';
    const version = createHash('sha256').update(css).digest('hex').slice(0, 12);
    cached = { css, url: `/theme.css?v=${version}` };
    return cached;
  };

  return {
    themeCss: () => build().css,
    themeCssUrl: () => build().url,
    defaultTheme: () => settings.get(defaultTheme),
    saveLook(accent, theme) {
      settings.set(accentColor, accent);
      settings.set(defaultTheme, theme);
      cached = undefined;
    },
  };
}
