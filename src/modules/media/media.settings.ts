/**
 * Media settings. The upload limit is changed on the Settings screen
 * (Phase 7); until then it stays at the default.
 */
import { z } from 'zod';
import { defineSetting } from '../settings/settings.service.js';

/** The hard ceiling for the setting, whatever is stored. */
export const UPLOAD_LIMIT_CEILING_MB = 50;

/** Largest file, in megabytes, that can be uploaded. */
export const maxUploadMb = defineSetting(
  'media.maxUploadMb',
  z.number().int().min(1).max(UPLOAD_LIMIT_CEILING_MB),
  10,
);
