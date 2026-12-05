/**
 * Form schemas for the setup wizard and the shape of the saved progress.
 * Error messages are i18n keys (see shared/forms.ts).
 */
import { z } from 'zod';
import { SUPPORTED_LOCALES, type Locale } from '../../i18n/index.js';
import { THEMES } from '../../shared/types.js';
import { passwordSchema } from '../auth/password.js';
import { SITE_DESCRIPTION_MAX, SITE_NAME_MAX } from '../settings/site.settings.js';

export const SETUP_STEPS = ['welcome', 'account', 'content', 'look'] as const;
export type SetupStep = (typeof SETUP_STEPS)[number];

export const STARTER_CHOICES = ['empty', 'docs', 'tutorials'] as const;
export type StarterChoice = (typeof STARTER_CHOICES)[number];

const requiredText = (max: number) =>
  z.string().trim().min(1, 'validation.required').max(max, 'validation.tooLong');

export const welcomeForm = z.object({
  siteName: requiredText(SITE_NAME_MAX),
  siteDescription: z.string().trim().max(SITE_DESCRIPTION_MAX, 'validation.tooLong'),
  language: z.enum(SUPPORTED_LOCALES as [Locale, ...Locale[]], 'validation.invalidChoice'),
});

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('validation.invalidEmail').max(254, 'validation.tooLong'));

export const accountForm = z
  .object({
    name: requiredText(80),
    email: emailSchema,
    password: passwordSchema,
    confirm: z.string(),
  })
  .refine((form) => form.password === form.confirm, {
    path: ['confirm'],
    error: 'validation.passwordsDontMatch',
  });

export const contentForm = z.object({
  starter: z.enum(STARTER_CHOICES, 'validation.invalidChoice'),
});

export const lookForm = z
  .object({
    accent: z.string(),
    customAccent: z.string().optional(),
    theme: z.enum(THEMES, 'validation.invalidChoice'),
  })
  .transform(({ accent, customAccent, theme }) => ({
    accent: (accent === 'custom' ? (customAccent ?? '') : accent).toLowerCase(),
    theme,
  }))
  .refine((form) => /^#[0-9a-f]{6}$/.test(form.accent), {
    path: ['accent'],
    error: 'validation.invalidColor',
  });

/** Answers saved between steps, so a reload or a back button loses nothing. */
export const setupDraftSchema = z.object({
  siteName: z.string().optional(),
  siteDescription: z.string().optional(),
  language: z.enum(SUPPORTED_LOCALES as [Locale, ...Locale[]]).optional(),
  ownerName: z.string().optional(),
  ownerEmail: z.string().optional(),
  ownerPasswordHash: z.string().optional(),
  starter: z.enum(STARTER_CHOICES).optional(),
});
export type SetupDraft = z.infer<typeof setupDraftSchema>;
