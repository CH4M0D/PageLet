/**
 * What the Settings screen changes: the site's details, search engines and
 * the upload limit. (Email has its own service; appearance has its own
 * screen.) Owners and admins only.
 */
import type { Locale } from '../../i18n/index.js';
import type { Actor } from '../../shared/types.js';
import { assertCan } from '../auth/permissions.js';
import { maxUploadMb } from '../media/media.settings.js';
import { hideFromSearchEngines } from './seo.settings.js';
import type { SettingsService } from './settings.service.js';
import { siteDescription, siteLanguage, siteName, siteTimeZone } from './site.settings.js';

export interface GeneralSettings {
  name: string;
  description: string;
  language: Locale;
  timeZone: string;
}

export interface SiteSettingsService {
  general(): GeneralSettings;
  saveGeneral(actor: Actor, input: GeneralSettings): void;
  saveName(actor: Actor, name: string): void;
  hiddenFromSearch(): boolean;
  saveSearch(actor: Actor, hide: boolean): void;
  uploadLimitMb(): number;
  saveUploadLimit(actor: Actor, mb: number): void;
}

export function createSiteSettingsService(settings: SettingsService): SiteSettingsService {
  return {
    general: () => ({
      name: settings.get(siteName),
      description: settings.get(siteDescription),
      language: settings.get(siteLanguage),
      timeZone: settings.get(siteTimeZone),
    }),
    saveGeneral(actor, input) {
      assertCan(actor, 'settings.manage');
      settings.set(siteName, input.name);
      settings.set(siteDescription, input.description);
      settings.set(siteLanguage, input.language);
      settings.set(siteTimeZone, input.timeZone);
    },
    saveName(actor, name) {
      assertCan(actor, 'appearance.manage');
      settings.set(siteName, name);
    },
    hiddenFromSearch: () => settings.get(hideFromSearchEngines),
    saveSearch(actor, hide) {
      assertCan(actor, 'settings.manage');
      settings.set(hideFromSearchEngines, hide);
    },
    uploadLimitMb: () => settings.get(maxUploadMb),
    saveUploadLimit(actor, mb) {
      assertCan(actor, 'settings.manage');
      settings.set(maxUploadMb, mb);
    },
  };
}
