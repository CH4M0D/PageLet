/**
 * Visitor statistics settings. Changed on the Settings screen.
 */
import { z } from 'zod';
import { defineSetting } from '../settings/settings.service.js';

/** On by default; switching it off deletes everything counted so far. */
export const statsEnabled = defineSetting('stats.enabled', z.boolean(), true);

/**
 * Today's random key for visitor hashes. Replaced (and the old one
 * forgotten) when the day changes, so visits can't be linked across days.
 */
export const statsDailyKey = defineSetting(
  'stats.dailyKey',
  z.object({ day: z.string(), key: z.string().min(32) }).nullable(),
  null,
);
