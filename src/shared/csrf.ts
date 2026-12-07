/**
 * Protection against cross-site request forgery (another website making a
 * signed-in visitor's browser submit a form here). Two independent checks
 * run on every state-changing request:
 *
 *  1. Origin: the Origin (or Referer) header must be this site.
 *  2. Token: the form field `_csrf` or the `x-csrf-token` header must match
 *     the session's CSRF token. Before sign-in (login and setup forms) the
 *     token comes from a random cookie instead.
 *
 * File upload forms (multipart) are read as a stream, so their `_csrf` field
 * isn't known when the hooks run. Routes that accept such forms opt in, and
 * src/shared/uploads.ts checks the token before reading any file.
 */
import type { FastifyRequest } from 'fastify';
import { safeEqual } from './crypto.js';
import { AppError } from './errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export const CSRF_FIELD = '_csrf';
export const CSRF_HEADER = 'x-csrf-token';

export function isSafeMethod(method: string): boolean {
  return SAFE_METHODS.has(method);
}

/** The origin requests should come from: PUBLIC_URL if set, otherwise this request's host. */
export function expectedOrigin(request: FastifyRequest, publicUrl: string | undefined): string {
  if (publicUrl) return new URL(publicUrl).origin;
  return `${request.protocol}://${request.host}`;
}

function requestOrigin(request: FastifyRequest): string | undefined {
  const origin = request.headers.origin;
  if (origin && origin !== 'null') return origin;
  const referer = request.headers.referer;
  if (!referer) return undefined;
  try {
    return new URL(referer).origin;
  } catch {
    return undefined;
  }
}

function submittedToken(request: FastifyRequest): string | undefined {
  const header = request.headers[CSRF_HEADER];
  if (typeof header === 'string') return header;
  const body = request.body;
  if (body && typeof body === 'object' && CSRF_FIELD in body) {
    const value = (body as Record<string, unknown>)[CSRF_FIELD];
    if (typeof value === 'string') return value;
  }
  return undefined;
}

function failer(request: FastifyRequest) {
  // The reason is logged (never the tokens themselves) because a wrong
  // PUBLIC_URL or a proxy rewriting Host looks exactly like an attack here.
  return (details: Record<string, unknown>): never => {
    request.log.warn({ url: request.url, ...details }, 'CSRF check failed');
    throw new AppError('FORBIDDEN', 'errors.csrf.message');
  };
}

/** Throws a 403 AppError unless the request comes from this site. */
export function verifyOrigin(request: FastifyRequest, publicUrl: string | undefined): void {
  const origin = requestOrigin(request);
  const expected = expectedOrigin(request, publicUrl);
  if (origin !== expected) failer(request)({ reason: 'origin', origin: origin ?? null, expected });
}

/** Throws a 403 AppError unless `token` matches the expected one. */
export function verifyToken(
  request: FastifyRequest,
  token: string | undefined,
  expectedToken: string | undefined,
): void {
  const fail = failer(request);
  if (!expectedToken) fail({ reason: 'no-expected-token' });
  if (!token) fail({ reason: 'no-submitted-token' });
  if (!safeEqual(token ?? '', expectedToken ?? '')) fail({ reason: 'token-mismatch' });
}

/** Throws a 403 AppError unless the request passes both checks. */
export function verifyCsrf(
  request: FastifyRequest,
  expectedToken: string | undefined,
  publicUrl: string | undefined,
): void {
  verifyOrigin(request, publicUrl);
  verifyToken(request, submittedToken(request), expectedToken);
}

/** True when the token came in the x-csrf-token header (requests made by our scripts). */
export const hasCsrfHeader = (request: FastifyRequest): boolean =>
  typeof request.headers[CSRF_HEADER] === 'string';
