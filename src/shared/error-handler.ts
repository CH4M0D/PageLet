/**
 * The single place where errors become responses.
 *
 * Browsers get a friendly HTML page in the site's language; API calls get
 * `{ "error": { "code", "message", "details"? } }`. Unexpected errors are
 * logged with their stack trace but never shown to the user, because stack
 * traces leak file paths and library versions.
 */
import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { ZodError } from 'zod';
import { createTranslator, DEFAULT_LOCALE, type MessageKey } from '../i18n/index.js';
import { AppError, type ErrorCode } from './errors.js';
import type { LocalsFactory } from './view-context.js';

const TITLE_KEYS: Record<ErrorCode, MessageKey> = {
  BAD_REQUEST: 'errors.badRequest.title',
  VALIDATION: 'errors.validation.title',
  UNAUTHORIZED: 'errors.unauthorized.title',
  FORBIDDEN: 'errors.forbidden.title',
  NOT_FOUND: 'errors.notFound.title',
  CONFLICT: 'errors.conflict.title',
  PAYLOAD_TOO_LARGE: 'errors.payloadTooLarge.title',
  RATE_LIMITED: 'errors.rateLimited.title',
  INTERNAL: 'errors.internal.title',
  UNAVAILABLE: 'errors.unavailable.title',
};

const CLIENT_STATUS_CODES: Partial<Record<number, [ErrorCode, MessageKey]>> = {
  401: ['UNAUTHORIZED', 'errors.unauthorized.message'],
  403: ['FORBIDDEN', 'errors.forbidden.message'],
  404: ['NOT_FOUND', 'errors.notFound.message'],
  413: ['PAYLOAD_TOO_LARGE', 'errors.payloadTooLarge.message'],
  429: ['RATE_LIMITED', 'errors.rateLimited.message'],
};

const fallbackTranslate = createTranslator(DEFAULT_LOCALE);

function isFastifyError(error: unknown): error is FastifyError {
  return error instanceof Error && typeof (error as Partial<FastifyError>).statusCode === 'number';
}

/** Turns anything thrown into an AppError, keeping the original as `cause`. */
export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof ZodError) {
    return new AppError('VALIDATION', 'errors.validation.message', {
      details: error.issues.map(({ path, message }) => ({ path, message })),
      cause: error,
    });
  }
  if (isFastifyError(error) && error.statusCode !== undefined && error.statusCode < 500) {
    const [code, key] = CLIENT_STATUS_CODES[error.statusCode] ?? [
      'BAD_REQUEST',
      'errors.badRequest.message',
    ];
    return new AppError(code, key, { cause: error });
  }
  return new AppError('INTERNAL', 'errors.internal.message', { cause: error });
}

/** API routes and JSON-only clients get JSON; everything else gets HTML. */
export function wantsJson(request: FastifyRequest): boolean {
  const url = request.url;
  if (url.startsWith('/api/') || url.startsWith('/admin/api/') || url === '/healthz') return true;
  const accept = request.headers.accept ?? '';
  return accept.includes('application/json') && !accept.includes('text/html');
}

async function sendError(
  request: FastifyRequest,
  reply: FastifyReply,
  error: AppError,
  locals: LocalsFactory,
): Promise<FastifyReply> {
  if (error.status >= 500) request.log.error({ err: error.cause ?? error }, 'request failed');
  else request.log.debug({ code: error.code, url: request.url }, 'client error');

  // The error may have happened before the route's hooks set the locals, or
  // because the database is down. Then answer in English rather than fail again.
  if (!wantsJson(request) && !reply.locals) {
    try {
      reply.locals = locals(request, reply);
    } catch {
      // Leave locals unset: rendering below falls back to plain text.
    }
  }
  const t = reply.locals?.t ?? fallbackTranslate;
  const message = t(error.messageKey, error.params);
  reply.status(error.status).header('cache-control', 'no-store');

  if (wantsJson(request)) {
    const body: { code: ErrorCode; message: string; details?: unknown } = {
      code: error.code,
      message,
    };
    if (error.details !== undefined) body.details = error.details;
    return reply.send({ error: body });
  }

  const data = {
    title: t(TITLE_KEYS[error.code]),
    message,
    statusLabel: t('errors.errorCode', { status: error.status }),
    homeLabel: t('errors.backHome'),
    // A reader who followed a broken link gets a way to look for the page.
    search:
      error.code === 'NOT_FOUND' && !request.url.startsWith('/admin')
        ? {
            prompt: t('public.notFound.search'),
            label: t('public.search.label'),
            placeholder: t('public.search.placeholder'),
            submit: t('public.search.submit'),
          }
        : null,
  };
  let html: string;
  try {
    html = await reply.viewAsync('errors/error.eta', data);
  } catch (renderError) {
    // The error page itself failed (e.g. a missing template). Fall back to text
    // so the user still sees something sensible.
    request.log.error({ err: renderError }, 'error page failed to render');
    return reply.type('text/plain; charset=utf-8').send(`${data.title}\n\n${message}`);
  }
  return reply.type('text/html; charset=utf-8').send(html);
}

export function registerErrorHandling(app: FastifyInstance, locals: LocalsFactory): void {
  app.setNotFoundHandler((request, reply) =>
    sendError(request, reply, new AppError('NOT_FOUND', 'errors.notFound.message'), locals),
  );
  app.setErrorHandler((error, request, reply) =>
    sendError(request, reply, toAppError(error), locals),
  );
}
