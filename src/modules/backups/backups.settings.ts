/**
 * Backup settings. Until someone changes them on the Backups screen, the
 * installer's answer ("make a backup every day?", the AUTO_BACKUPS variable)
 * decides whether automatic backups run.
 */
import { z } from 'zod';
import { defineSetting } from '../settings/settings.service.js';

export const DEFAULT_KEEP = 14;
export const KEEP_MAX = 90;

export const backupSchedule = defineSetting(
  'backups.schedule',
  z.object({ enabled: z.boolean(), keep: z.number().int().min(1).max(KEEP_MAX) }).nullable(),
  null,
);
