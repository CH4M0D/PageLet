/**
 * Connects HTTP requests to the auth service:
 *  - reads the session cookie and sets `request.auth`
 *  - gives every admin/setup page a CSRF token (`request.csrfToken`)
 *  - checks CSRF on every POST/PUT/PATCH/DELETE
 *  - provides `requireUser` for routes that need a signed-in user
 *
 * Registered directly on the root app (not as an encapsulated plugin), so
 * the hooks cover every route.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomToken } from '../../shared/crypto.js';
import { hasCsrfHeader, isSafeMethod, verifyCsrf, verifyOrigin } from '../../shared/csrf.js';
import { AppError } from '../../shared/errors.js';
import { wantsJson } from '../../shared/error-handler.js';
import { SESSION_TTL, type AuthContext, type AuthService } from './auth.service.js';

declare module 'fastify' {
  interface FastifyRequest {
    auth: AuthContext | null;
    csrfToken: string;
    /** A multipart form whose `_csrf` field still has to be checked (see uploads.ts). */
    csrfPending: boolean;
  }
  interface FastifyContextConfig {
    /** Accepts plain HTML upload forms (multipart with a `_csrf` field first). */
    multipartForm?: boolean;
  }
}

export const SESSION_COOKIE = 'pagelet_session';
const ANON_CSRF_COOKIE = 'pagelet_csrf';

const baseCookie = { path: '/', httpOnly: true, sameSite: 'lax', secure: 'auto' } as const;

export function setSessionCookie(reply: FastifyReply, token: string): void {
  reply.setCookie(SESSION_COOKIE, token, { ...baseCookie, maxAge: SESSION_TTL / 1000 });
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.clearCookie(SESSION_COOKIE, { path: '/' });
}

/** Pages that show forms before sign-in need an anonymous CSRF cookie; public pages set no cookies. */
const needsAnonymousToken = (url: string): boolean =>
  url.startsWith('/admin') || url.startsWith('/setup');

export function registerSession(
  app: FastifyInstance,
  deps: { auth: AuthService; publicUrl: string | undefined },
): void {
  app.decorateRequest('auth', null);
  app.decorateRequest('csrfToken', '');
  app.decorateRequest('csrfPending', false);

  app.addHook('onRequest', async (request, reply) => {
    const token = request.cookies[SESSION_COOKIE];
    if (token) {
      const context = deps.auth.authenticate(token);
      if (context) request.auth = context;
      else clearSessionCookie(reply);
    }

    if (request.auth) {
      request.csrfToken = request.auth.session.csrfToken;
    } else if (needsAnonymousToken(request.url)) {
      let anonymous = request.cookies[ANON_CSRF_COOKIE];
      if (!anonymous || anonymous.length < 32) {
        anonymous = randomToken();
        reply.setCookie(ANON_CSRF_COOKIE, anonymous, baseCookie);
      }
      request.csrfToken = anonymous;
    }
  });

  app.addHook('preHandler', async (request) => {
    if (isSafeMethod(request.method)) return;
    // A plain upload form: its token is the form's first field, checked by
    // readUploads() before any file is read. Only routes that opt in.
    if (
      request.isMultipart() &&
      !hasCsrfHeader(request) &&
      request.routeOptions.config.multipartForm === true
    ) {
      verifyOrigin(request, deps.publicUrl);
      request.csrfPending = true;
      return;
    }
    verifyCsrf(request, request.csrfToken || undefined, deps.publicUrl);
  });
}

/** Only lets an admin path through to the sign-in page as `next`, never another site. */
export function safeNextPath(value: unknown): string {
  return typeof value === 'string' && /^\/admin(\/|$|\?)/.test(value) ? value : '/admin';
}

/** The signed-in user, for routes behind `requireUser`. */
export function currentUser(request: FastifyRequest): AuthContext['user'] {
  if (!request.auth) throw new AppError('UNAUTHORIZED', 'errors.unauthorized.message');
  return request.auth.user;
}

/** preHandler for pages that need a signed-in user. */
export async function requireUser(request: FastifyRequest, reply: FastifyReply): Promise<void> {
  if (request.auth) return;
  if (wantsJson(request)) throw new AppError('UNAUTHORIZED', 'errors.unauthorized.message');
  const next = request.method === 'GET' ? `?next=${encodeURIComponent(request.url)}` : '';
  await reply.redirect(`/admin/login${next}`, 303);
}
