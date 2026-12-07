/**
 * Sends the few emails the site needs: invites, password resets and the
 * Settings screen's test email. All are plain text, with no tracking.
 *
 * Mail goes out through a `TransportFactory`, so tests swap in an outbox
 * instead of a real server (see tests/helpers/app.ts).
 */
import nodemailer from 'nodemailer';
import { AppError } from '../../shared/errors.js';
import type { SecretBox } from '../../shared/secret-box.js';
import type { Actor } from '../../shared/types.js';
import { assertCan } from '../auth/permissions.js';
import type { SettingsService } from '../settings/settings.service.js';
import { smtpSettings, type SmtpConfig, type SmtpSecurity } from './email.settings.js';

export interface OutgoingMail {
  from: { name: string; address: string };
  to: string;
  subject: string;
  text: string;
}

export interface MailTransport {
  send(mail: OutgoingMail): Promise<void>;
}

/** SMTP settings with the password readable. */
export type SmtpConnection = SmtpConfig;
export type TransportFactory = (connection: SmtpConnection) => MailTransport;

/** What the Settings screen shows. The password itself never leaves the server. */
export interface SmtpView {
  host: string;
  port: number;
  security: SmtpSecurity;
  username: string;
  fromAddress: string;
  fromName: string;
  hasPassword: boolean;
  /** A password is stored but can't be read (APP_SECRET changed): enter it again. */
  passwordLost: boolean;
}

export interface SmtpInput {
  host: string;
  port: number;
  security: SmtpSecurity;
  username: string;
  /** Empty keeps the saved password. */
  password: string;
  /** Removes the saved password (for servers that need none). */
  clearPassword: boolean;
  fromAddress: string;
  fromName: string;
}

export interface EmailService {
  isConfigured(): boolean;
  view(): SmtpView | null;
  save(actor: Actor, input: SmtpInput): void;
  remove(actor: Actor): void;
  /** Throws AppError UNAVAILABLE when email isn't set up or the server refused. */
  send(to: string, message: { subject: string; text: string }): Promise<void>;
}

const REASON_MAX = 300;

export const smtpTransport: TransportFactory = (connection) => ({
  async send(mail) {
    const transporter = nodemailer.createTransport({
      host: connection.host,
      port: connection.port,
      secure: connection.security === 'tls',
      requireTLS: connection.security === 'starttls',
      ignoreTLS: connection.security === 'none',
      auth: connection.username
        ? { user: connection.username, pass: connection.password }
        : undefined,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 20_000,
    });
    try {
      await transporter.sendMail(mail);
    } finally {
      transporter.close();
    }
  },
});

export function createEmailService(deps: {
  settings: SettingsService;
  secrets: SecretBox;
  transport: TransportFactory;
  /** Sender name when none is set. */
  siteName: () => string;
}): EmailService {
  const stored = (): SmtpConfig | null => deps.settings.get(smtpSettings);

  /** The settings with the password opened, or undefined if they can't be used. */
  const connection = (): SmtpConnection | undefined => {
    const config = stored();
    if (!config) return undefined;
    if (config.password === '') return config;
    const password = deps.secrets.open(config.password);
    return password === undefined ? undefined : { ...config, password };
  };

  return {
    isConfigured: () => connection() !== undefined,

    view() {
      const config = stored();
      if (!config) return null;
      const { password, ...rest } = config;
      return {
        ...rest,
        hasPassword: password !== '',
        passwordLost: password !== '' && deps.secrets.open(password) === undefined,
      };
    },

    save(actor, input) {
      assertCan(actor, 'settings.manage');
      const previous = stored();
      let password = '';
      if (input.password !== '') password = deps.secrets.seal(input.password);
      else if (!input.clearPassword) password = previous?.password ?? '';
      deps.settings.set(smtpSettings, {
        host: input.host,
        port: input.port,
        security: input.security,
        username: input.username,
        password,
        fromAddress: input.fromAddress,
        fromName: input.fromName,
      });
    },

    remove(actor) {
      assertCan(actor, 'settings.manage');
      deps.settings.set(smtpSettings, null);
    },

    async send(to, message) {
      const settings = connection();
      if (!settings) throw new AppError('UNAVAILABLE', 'email.errors.notConfigured');
      try {
        await deps.transport(settings).send({
          from: {
            name: settings.fromName || deps.siteName(),
            address: settings.fromAddress || settings.username,
          },
          to,
          subject: message.subject,
          text: message.text,
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new AppError('UNAVAILABLE', 'email.errors.sendFailed', {
          params: { reason: reason.slice(0, REASON_MAX) },
          cause: error,
        });
      }
    },
  };
}
