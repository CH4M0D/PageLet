/**
 * Accepting an invite: the person opens the link, chooses their name and a
 * password, and is signed in. Lives outside the signed-in admin area.
 */
import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { AppError } from '../../shared/errors.js';
import { setFlash } from '../../shared/flash.js';
import { fieldErrors, keepValues, type FieldErrors } from '../../shared/forms.js';
import { clientInfo } from '../auth/auth.routes.js';
import type { AuthService } from '../auth/auth.service.js';
import { tokenQuery } from '../auth/auth.schemas.js';
import { SESSION_COOKIE, setSessionCookie } from '../auth/session.js';
import type { Invite } from './invites.repository.js';
import { acceptForm } from './users.schemas.js';
import type { UsersService } from './users.service.js';

const acceptLimit = { max: 10, timeWindow: '15 minutes' };

export function inviteRoutes(deps: { users: UsersService; auth: AuthService }): FastifyPluginAsync {
  const render = (
    reply: FastifyReply,
    state: {
      token: string;
      invite: Invite | undefined;
      values?: Record<string, string>;
      errors?: FieldErrors;
    },
    status?: number,
  ) =>
    reply
      .status(status ?? (state.invite ? 200 : 400))
      // Keeps the token in the address from leaking to other sites (see auth.routes.ts).
      .header('referrer-policy', 'same-origin')
      .view('auth/invite.eta', {
        token: state.invite ? state.token : '',
        invite: state.invite ?? null,
        values: state.values ?? {},
        errors: state.errors ?? {},
      });

  return async (app) => {
    app.get('/admin/invite', async (request, reply) => {
      const { token } = tokenQuery.parse(request.query);
      return render(reply, { token, invite: token ? deps.users.findInvite(token) : undefined });
    });

    app.post('/admin/invite', { config: { rateLimit: acceptLimit } }, async (request, reply) => {
      const t = reply.locals?.t;
      const token = tokenQuery.safeParse(request.body).data?.token ?? '';
      const invite = token ? deps.users.findInvite(token) : undefined;
      if (!invite) return render(reply, { token, invite });

      const values = keepValues(request.body);
      const parsed = acceptForm.safeParse(request.body);
      const errors: FieldErrors = parsed.success || !t ? {} : fieldErrors(parsed.error, t);
      if (!invite.email && parsed.success && parsed.data.email === '' && t) {
        errors.email = t('validation.required');
      }
      if (!parsed.success || Object.keys(errors).length > 0) {
        return render(reply, { token, invite, values, errors }, 400);
      }

      try {
        const user = await deps.users.acceptInvite(token, parsed.data);
        const previous = request.cookies[SESSION_COOKIE];
        if (previous) deps.auth.logout(previous);
        setSessionCookie(reply, deps.auth.createSession(user.id, clientInfo(request)));
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        if (error.messageKey === 'invite.invalidLink')
          return render(reply, { token, invite: undefined });
        if (error.code === 'CONFLICT' && t) {
          return render(
            reply,
            { token, invite, values, errors: { email: t(error.messageKey) } },
            409,
          );
        }
        throw error;
      }
      setFlash(reply, 'invite.welcome');
      return reply.redirect('/admin', 303);
    });
  };
}
