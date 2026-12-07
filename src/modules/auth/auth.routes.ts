/**
 * Sign-in, sign-out, "forgot password" and the reset-password page.
 *
 * Signing in always creates a brand-new session (and deletes any old one
 * from the same browser), so a session id planted before login is useless.
 */
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { AppError } from '../../shared/errors.js';
import { setFlash } from '../../shared/flash.js';
import { fieldErrors, keepValues } from '../../shared/forms.js';
import { HOUR } from '../../shared/time.js';
import { siteOrigin } from '../../shared/view-context.js';
import { resetEmail } from '../email/email.messages.js';
import type { EmailService } from '../email/email.service.js';
import { RESET_TTL, type AuthService, type ClientInfo } from './auth.service.js';
import { forgotForm, loginForm, resetForm, tokenQuery } from './auth.schemas.js';
import { clearSessionCookie, safeNextPath, SESSION_COOKIE, setSessionCookie } from './session.js';

export function clientInfo(request: FastifyRequest): ClientInfo {
  return { ip: request.ip, userAgent: request.headers['user-agent'] ?? null };
}

/** Per-IP limits; the per-account lockout lives in the auth service. */
const loginLimit = { max: 10, timeWindow: '1 minute' };
const resetLimit = { max: 10, timeWindow: '15 minutes' };
const forgotLimit = { max: 5, timeWindow: '15 minutes' };

export function authRoutes(deps: {
  auth: AuthService;
  email: EmailService;
  publicUrl: string | undefined;
}): FastifyPluginAsync {
  const { auth, email } = deps;
  return async (app) => {
    app.get('/admin/login', async (request, reply) => {
      if (request.auth) return reply.redirect('/admin', 303);
      const next = safeNextPath((request.query as Record<string, unknown>).next);
      return reply.view('auth/login.eta', { values: { email: '', next }, error: null });
    });

    app.post('/admin/login', { config: { rateLimit: loginLimit } }, async (request, reply) => {
      const parsed = loginForm.safeParse(request.body);
      const next = safeNextPath(parsed.data?.next);
      const t = reply.locals?.t;
      if (!parsed.success || !t) {
        return reply.status(400).view('auth/login.eta', {
          values: { email: parsed.data?.email ?? '', next },
          error: t && parsed.error ? Object.values(fieldErrors(parsed.error, t))[0] : null,
        });
      }

      try {
        const { token } = await auth.login(
          parsed.data.email,
          parsed.data.password,
          clientInfo(request),
        );
        const previous = request.cookies[SESSION_COOKIE];
        if (previous) auth.logout(previous);
        setSessionCookie(reply, token);
        return await reply.redirect(next, 303);
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        return reply.status(error.status).view('auth/login.eta', {
          values: { email: parsed.data.email, next },
          error: t(error.messageKey, error.params),
        });
      }
    });

    app.post('/admin/logout', async (request, reply) => {
      const token = request.cookies[SESSION_COOKIE];
      if (token) auth.logout(token);
      clearSessionCookie(reply);
      setFlash(reply, 'auth.login.signedOut');
      return reply.redirect('/admin/login', 303);
    });

    app.get('/admin/forgot', async (_request, reply) =>
      reply.view('auth/forgot.eta', {
        emailReady: email.isConfigured(),
        sent: false,
        values: { email: '' },
        errors: {},
      }),
    );

    // Answers the same whether or not the address has an account, and sends
    // the email after responding, so neither the page nor its timing tells
    // anyone which addresses are signed up.
    app.post('/admin/forgot', { config: { rateLimit: forgotLimit } }, async (request, reply) => {
      if (!email.isConfigured()) return reply.redirect('/admin/forgot', 303);
      const t = reply.locals?.t;
      const parsed = forgotForm.safeParse(request.body);
      if (!parsed.success) {
        return reply.status(400).view('auth/forgot.eta', {
          emailReady: true,
          sent: false,
          values: keepValues(request.body),
          errors: t ? fieldErrors(parsed.error, t) : {},
        });
      }
      const token = auth.createPasswordReset(parsed.data.email);
      if (token && t && reply.locals) {
        const message = resetEmail(t, {
          site: reply.locals.siteName,
          link: `${siteOrigin(request, deps.publicUrl)}/admin/reset?token=${token}`,
          hours: RESET_TTL / HOUR,
        });
        email.send(parsed.data.email, message).catch((error: unknown) => {
          request.log.warn({ err: error }, 'could not send a password reset email');
        });
      }
      return reply.view('auth/forgot.eta', {
        emailReady: true,
        sent: true,
        values: { email: parsed.data.email },
        errors: {},
      });
    });

    app.get('/admin/reset', async (request, reply) => {
      const { token } = tokenQuery.parse(request.query);
      const valid = token !== '' && auth.isResetTokenValid(token);
      return (
        reply
          .status(valid ? 200 : 400)
          // Keeps the token in this URL from leaking to other sites. Not
          // 'no-referrer': with that, browsers send `Origin: null` on the form's
          // own POST, and the CSRF origin check rightly rejects it.
          .header('referrer-policy', 'same-origin')
          .view('auth/reset.eta', { token, valid, errors: {} })
      );
    });

    app.post('/admin/reset', { config: { rateLimit: resetLimit } }, async (request, reply) => {
      const parsed = resetForm.safeParse(request.body);
      const t = reply.locals?.t;
      if (!parsed.success) {
        const token = tokenQuery.safeParse(request.body).data?.token ?? '';
        return reply.status(400).view('auth/reset.eta', {
          token,
          valid: true,
          errors: t ? fieldErrors(parsed.error, t) : {},
        });
      }
      try {
        await auth.resetPassword(parsed.data.token, parsed.data.password);
      } catch (error) {
        if (error instanceof AppError && error.messageKey === 'auth.reset.invalidLink') {
          return reply.status(400).view('auth/reset.eta', { token: '', valid: false, errors: {} });
        }
        throw error;
      }
      setFlash(reply, 'auth.login.passwordChanged');
      return reply.redirect('/admin/login', 303);
    });
  };
}
