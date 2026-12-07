/**
 * The outgoing mail server, entered on the Settings screen. Email is
 * optional: with no server saved, everything still works and the admin shows
 * copyable links instead of sending them.
 *
 * The password is stored sealed with APP_SECRET (shared/secret-box.ts).
 */
import { z } from 'zod';
import { defineSetting } from '../settings/settings.service.js';

export const SMTP_SECURITY = ['starttls', 'tls', 'none'] as const;
export type SmtpSecurity = (typeof SMTP_SECURITY)[number];

export const smtpConfigSchema = z.object({
  host: z.string().min(1).max(253),
  port: z.number().int().min(1).max(65535),
  /** starttls: upgrade on 587; tls: encrypted from the start on 465; none: local relays only. */
  security: z.enum(SMTP_SECURITY),
  username: z.string().max(254),
  /** Sealed with APP_SECRET, or '' when the server needs no password. */
  password: z.string().max(2000),
  fromAddress: z.string().max(254),
  fromName: z.string().max(80),
});
export type SmtpConfig = z.infer<typeof smtpConfigSchema>;

export const smtpSettings = defineSetting<SmtpConfig | null>(
  'smtp',
  smtpConfigSchema.nullable(),
  null,
);
