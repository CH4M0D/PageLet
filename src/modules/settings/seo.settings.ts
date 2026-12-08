/**
 * Search engine and footer settings. Changed on the Settings screen (Phase 7);
 * until then they keep these defaults.
 */
import { z } from 'zod';
import { defineSetting } from './settings.service.js';

/** Asks search engines not to index the site (robots.txt, meta robots, X-Robots-Tag). */
export const hideFromSearchEngines = defineSetting('seo.hide', z.boolean(), false);

/** The "Powered by PageLet" link in the public footer. */
export const showPoweredBy = defineSetting('site.poweredBy', z.boolean(), true);
