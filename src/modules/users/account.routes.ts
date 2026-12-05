/**
 * "Your account": profile, password and the list of signed-in devices.
 * Registered inside the admin area, so every route here has a signed-in user.
 */
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { AppError } from '../../shared/errors.js';
import { setFlash } from '../../shared/flash.js';
import { fieldErrors, type FieldErrors } from '../../shared/forms.js';
import { formatRelativeTime, type Clock } from '../../shared/time.js';
import { describeUserAgent } from '../../shared/user-agent.js';
import type { AuthContext, AuthService } from '../auth/auth.service.js';
import { passwordSchema } from '../auth/password.js';
import { emailSchema } from '../setup/setup.schemas.js';
import type { AccountService } from './account.service.js';

const profileForm = z.object({
  name: z.string().trim().min(1, 'validation.required').max(80, 'validation.tooLong'),
  email: emailSchema,
});

const passwordForm = z
  .object({
    current: z.string().min(1, 'validation.required'),
    password: passwordSchema,
    confirm: z.string(),
  })
  .refine((form) => form.password === form.confirm, {
    path: ['confirm'],
    error: 'validation.passwordsDontMatch',
  });

const sessionParams = z.object({ id: z.coerce.number().int().positive() });

interface AccountPageState {
  profileValues?: Record<string, string>;
  profileErrors?: FieldErrors;
  passwordErrors?: FieldErrors;
}

export function accountRoutes(deps: {
  auth: AuthService;
  account: AccountService;
  clock: Clock;
}): FastifyPluginAsync {
  const currentAuth = (request: FastifyRequest): AuthContext => {
    if (!request.auth) throw new AppError('UNAUTHORIZED', 'errors.unauthorized.message');
    return request.auth;
  };

  const renderPage = (
    request: FastifyRequest,
    reply: FastifyReply,
    state: AccountPageState = {},
  ) => {
    const { user, session } = currentAuth(request);
    const lang = reply.locals?.lang ?? 'en';
    const now = deps.clock();
    const sessions = deps.auth.listSessions(user.id).map((s) => ({
      id: s.id,
      current: s.id === session.id,
      device: describeUserAgent(s.userAgent),
      ip: s.ip,
      lastActive: formatRelativeTime(s.lastSeenAt, now, lang),
    }));
    const hasErrors = Boolean(state.profileErrors ?? state.passwordErrors);
    return reply.status(hasErrors ? 400 : 200).view('admin/account.eta', {
      profileValues: state.profileValues ?? { name: user.name, email: user.email },
      profileErrors: state.profileErrors ?? {},
      passwordErrors: state.passwordErrors ?? {},
      sessions,
    });
  };
  return async (app) => {
    app.get('/account', async (request, reply) => renderPage(request, reply));

    app.post('/account/profile', async (request, reply) => {
      const { user } = currentAuth(request);
      const t = reply.locals?.t;
      const parsed = profileForm.safeParse(request.body);
      if (!parsed.success) {
        const values = request.body as Record<string, string>;
        return renderPage(request, reply, {
          profileValues: { name: values.name ?? '', email: values.email ?? '' },
          profileErrors: t ? fieldErrors(parsed.error, t) : {},
        });
      }
      try {
        deps.account.updateProfile(user.id, parsed.data);
      } catch (error) {
        if (error instanceof AppError && error.code === 'CONFLICT' && t) {
          return renderPage(request, reply, {
            profileValues: parsed.data,
            profileErrors: { email: t(error.messageKey) },
          });
        }
        throw error;
      }
      setFlash(reply, 'account.profile.saved');
      return reply.redirect('/admin/account', 303);
    });

    app.post('/account/password', async (request, reply) => {
      const { user, session } = currentAuth(request);
      const t = reply.locals?.t;
      const parsed = passwordForm.safeParse(request.body);
      if (!parsed.success) {
        return renderPage(request, reply, {
          passwordErrors: t ? fieldErrors(parsed.error, t) : {},
        });
      }
      try {
        await deps.auth.changePassword(
          user.id,
          parsed.data.current,
          parsed.data.password,
          session.id,
        );
      } catch (error) {
        if (
          error instanceof AppError &&
          error.messageKey === 'account.password.currentWrong' &&
          t
        ) {
          return renderPage(request, reply, { passwordErrors: { current: t(error.messageKey) } });
        }
        throw error;
      }
      setFlash(reply, 'account.password.changed');
      return reply.redirect('/admin/account', 303);
    });

    app.post('/account/sessions/:id/revoke', async (request, reply) => {
      const { user } = currentAuth(request);
      deps.auth.revokeSession(user.id, sessionParams.parse(request.params).id);
      setFlash(reply, 'account.sessions.revoked');
      return reply.redirect('/admin/account', 303);
    });

    app.post('/account/sessions/revoke-others', async (request, reply) => {
      const { user, session } = currentAuth(request);
      deps.auth.revokeOtherSessions(user.id, session.id);
      setFlash(reply, 'account.sessions.revokedOthers');
      return reply.redirect('/admin/account', 303);
    });
  };
}
