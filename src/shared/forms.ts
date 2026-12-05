/**
 * Helpers for server-rendered forms.
 *
 * Zod schemas use i18n keys (like 'validation.required') as their error
 * messages. `fieldErrors` turns a failed parse into one translated message
 * per field, ready to show next to each input.
 */
import type { ZodError } from 'zod';
import type { MessageKey, Translate } from '../i18n/index.js';

export type FieldErrors = Record<string, string>;

const isValidationKey = (message: string): message is MessageKey =>
  message.startsWith('validation.');

export function fieldErrors(error: ZodError, t: Translate): FieldErrors {
  const errors: FieldErrors = {};
  for (const issue of error.issues) {
    const field = String(issue.path[0] ?? '_form');
    if (field in errors) continue; // first problem per field is enough
    const params: Record<string, number> = {};
    if ('minimum' in issue) params.min = Number(issue.minimum);
    if ('maximum' in issue) params.max = Number(issue.maximum);
    errors[field] = t(
      isValidationKey(issue.message) ? issue.message : 'validation.invalid',
      params,
    );
  }
  return errors;
}

/** Form values to show again after an error. Password fields are never echoed back. */
export function keepValues(body: unknown, omit: readonly string[] = []): Record<string, string> {
  if (!body || typeof body !== 'object') return {};
  const values: Record<string, string> = {};
  for (const [key, value] of Object.entries(body)) {
    if (typeof value === 'string' && !omit.includes(key) && !/password|confirm|_csrf/i.test(key)) {
      values[key] = value;
    }
  }
  return values;
}
