/**
 * Site identity settings: shown in the public header, page titles and emails.
 */
import { z } from 'zod';
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, type Locale } from '../../i18n/index.js';
import { defineSetting } from './settings.service.js';

export const SITE_NAME_MAX = 80;
export const SITE_DESCRIPTION_MAX = 200;

export const siteName = defineSetting('site.name', z.string().min(1).max(SITE_NAME_MAX), 'docsite');

export const siteDescription = defineSetting(
  'site.description',
  z.string().max(SITE_DESCRIPTION_MAX),
  '',
);

export function isTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

/** Every time zone this server knows, for the Settings screen. */
export function timeZones(): string[] {
  const zones = Intl.supportedValuesOf('timeZone');
  return zones.includes('UTC') ? zones : ['UTC', ...zones];
}

/** Decides which day public dates fall on ("Updated 3 Dec"). */
export const siteTimeZone = defineSetting(
  'site.timeZone',
  z.string().max(64).refine(isTimeZone),
  'UTC',
);

export const siteLanguage = defineSetting<Locale>(
  'site.language',
  z.enum(SUPPORTED_LOCALES as [Locale, ...Locale[]]),
  DEFAULT_LOCALE,
);
