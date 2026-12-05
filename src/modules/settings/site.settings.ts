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

export const siteLanguage = defineSetting<Locale>(
  'site.language',
  z.enum(SUPPORTED_LOCALES as [Locale, ...Locale[]]),
  DEFAULT_LOCALE,
);
