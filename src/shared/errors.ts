/**
 * The one error type that services throw on purpose.
 *
 * An AppError carries a machine-readable code (which decides the HTTP status)
 * and an i18n message key (which decides what the user reads). The central
 * error handler turns it into a friendly HTML page or a JSON body. Anything
 * that is not an AppError is treated as a bug: logged in full, and shown to
 * the user only as a generic "something went wrong".
 */
import type { MessageKey, MessageParams } from '../i18n/index.js';

export const ERROR_STATUS = {
  BAD_REQUEST: 400,
  VALIDATION: 400,
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  PAYLOAD_TOO_LARGE: 413,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  UNAVAILABLE: 503,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

export interface AppErrorOptions {
  params?: MessageParams;
  /** Extra data for API clients, e.g. which form fields failed validation. */
  details?: unknown;
  cause?: unknown;
}

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly messageKey: MessageKey;
  readonly params: MessageParams | undefined;
  readonly details: unknown;

  constructor(code: ErrorCode, messageKey: MessageKey, options: AppErrorOptions = {}) {
    super(`${code}: ${messageKey}`, { cause: options.cause });
    this.name = 'AppError';
    this.code = code;
    this.messageKey = messageKey;
    this.params = options.params;
    this.details = options.details;
  }

  get status(): number {
    return ERROR_STATUS[this.code];
  }
}

export const notFound = (key: MessageKey = 'errors.notFound.message'): AppError =>
  new AppError('NOT_FOUND', key);

export const forbidden = (key: MessageKey = 'errors.forbidden.message'): AppError =>
  new AppError('FORBIDDEN', key);

export const badRequest = (key: MessageKey, options?: AppErrorOptions): AppError =>
  new AppError('BAD_REQUEST', key, options);

export const conflict = (key: MessageKey, options?: AppErrorOptions): AppError =>
  new AppError('CONFLICT', key, options);
