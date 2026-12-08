/**
 * Forms on the Settings screen. Checkboxes arrive only when ticked.
 */
import { z } from 'zod';
import { SUPPORTED_LOCALES, type Locale } from '../../i18n/index.js';
import { SMTP_SECURITY } from '../email/email.settings.js';
import { UPLOAD_LIMIT_CEILING_MB } from '../media/media.settings.js';
import { isTimeZone, SITE_DESCRIPTION_MAX, SITE_NAME_MAX } from './site.settings.js';

const checkbox = z
  .string()
  .optional()
  .transform((value) => value !== undefined);

export const siteNameField = z
  .string()
  .trim()
  .min(1, 'validation.required')
  .max(SITE_NAME_MAX, 'validation.tooLong');

export const generalForm = z.object({
  name: siteNameField,
  description: z.string().trim().max(SITE_DESCRIPTION_MAX, 'validation.tooLong'),
  language: z.enum(SUPPORTED_LOCALES as [Locale, ...Locale[]], 'validation.invalidChoice'),
  timeZone: z.string().refine(isTimeZone, { error: 'validation.invalidChoice' }),
});

export const searchForm = z.object({ hide: checkbox });

export const statsForm = z.object({ enabled: checkbox });

export const uploadsForm = z.object({
  maxUploadMb: z.coerce
    .number('validation.wholeNumber')
    .int('validation.wholeNumber')
    .min(1, 'validation.tooSmall')
    .max(UPLOAD_LIMIT_CEILING_MB, 'validation.tooBig'),
});

export const emailForm = z.object({
  host: z
    .string()
    .trim()
    .min(1, 'validation.required')
    .max(253, 'validation.tooLong')
    .regex(/^[a-z0-9.-]+$/i, { error: 'validation.invalidHost' }),
  port: z.coerce
    .number('validation.wholeNumber')
    .int('validation.wholeNumber')
    .min(1, 'validation.tooSmall')
    .max(65535, 'validation.tooBig'),
  security: z.enum(SMTP_SECURITY, 'validation.invalidChoice'),
  username: z.string().trim().max(254, 'validation.tooLong'),
  password: z.string().max(1000, 'validation.tooLong'),
  clearPassword: checkbox,
  fromAddress: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email('validation.invalidEmail').max(254, 'validation.tooLong')),
  fromName: z.string().trim().max(80, 'validation.tooLong'),
});
