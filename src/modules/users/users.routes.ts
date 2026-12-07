/**
 * The Users screen: who can sign in, pending invites, roles, removing people
 * and password reset links. Owners and admins only (checked in the service).
 *
 * New invite and reset links are shown once, on the page the form returns,
 * because only their hashes are stored. When email is set up they are also
 * sent; when it isn't (or sending fails) the link is there to copy.
 */
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '../../shared/errors.js';
import { setFlash } from '../../shared/flash.js';
import { fieldErrors, keepValues, type FieldErrors } from '../../shared/forms.js';
import { HOUR, DAY } from '../../shared/time.js';
import type { Actor } from '../../shared/types.js';
import { siteOrigin } from '../../shared/view-context.js';
import { currentUser } from '../auth/session.js';
import { inviteEmail, resetEmail } from '../email/email.messages.js';
import type { EmailService } from '../email/email.service.js';
import { ADMIN_RESET_TTL, INVITE_TTL, type UsersService } from './users.service.js';
import { inviteForm, roleForm, userIdParam } from './users.schemas.js';
import { z } from 'zod';

const inviteIdParam = z.object({ inviteId: z.coerce.number().int().positive() });

/** A link just made, shown once. */
interface Handout {
  kind: 'invite' | 'reset';
  link: string;
  /** Who it is for: an address or a person's name. */
  recipient: string | null;
  emailed: boolean;
  emailError: string | null;
}

interface PageState {
  values?: Record<string, string>;
  errors?: FieldErrors;
  handout?: Handout;
}

export function usersRoutes(deps: {
  users: UsersService;
  email: EmailService;
  publicUrl: string | undefined;
}): FastifyPluginAsync {
  const renderList = (
    request: FastifyRequest,
    reply: FastifyReply,
    state: PageState = {},
    status = 200,
  ) => {
    const actor = currentUser(request);
    const { users, invites } = deps.users.list(actor);
    const roles = deps.users.assignableRoles(actor);
    return reply.status(status).view('admin/users/list.eta', {
      users: users.map((user) => ({
        ...user,
        isMe: user.id === actor.id,
        manageable: deps.users.canManage(actor, user),
      })),
      invites: invites.map((invite) => ({ ...invite, revocable: roles.includes(invite.role) })),
      roles,
      emailReady: deps.email.isConfigured(),
      values: state.values ?? { email: '', role: 'editor' },
      errors: state.errors ?? {},
      handout: state.handout ?? null,
      inviteDays: INVITE_TTL / DAY,
      resetHours: ADMIN_RESET_TTL / HOUR,
    });
  };

  /** Sends an email if possible; returns the reason it couldn't, or null. */
  const trySend = async (
    reply: FastifyReply,
    to: string,
    message: { subject: string; text: string },
  ): Promise<string | null> => {
    try {
      await deps.email.send(to, message);
      return null;
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
      reply.log.warn({ err: error.cause ?? error }, 'could not send email');
      return reply.locals?.t(error.messageKey, error.params) ?? error.message;
    }
  };

  return async (app) => {
    app.get('/users', async (request, reply) => renderList(request, reply));

    app.post(
      '/users/invites',
      { config: { rateLimit: { max: 30, timeWindow: '1 hour' } } },
      async (request, reply) => {
        const actor: Actor = currentUser(request);
        const t = reply.locals?.t;
        const parsed = inviteForm.safeParse(request.body);
        if (!parsed.success) {
          return renderList(
            request,
            reply,
            {
              values: keepValues(request.body),
              errors: t ? fieldErrors(parsed.error, t) : {},
            },
            400,
          );
        }
        const email = parsed.data.email || null;
        let created;
        try {
          created = deps.users.invite(actor, { email, role: parsed.data.role });
        } catch (error) {
          if (error instanceof AppError && error.code === 'CONFLICT' && t) {
            return renderList(
              request,
              reply,
              { values: keepValues(request.body), errors: { email: t(error.messageKey) } },
              409,
            );
          }
          throw error;
        }

        const link = `${siteOrigin(request, deps.publicUrl)}/admin/invite?token=${created.token}`;
        let emailed = false;
        let emailError: string | null = null;
        if (email && deps.email.isConfigured() && t && reply.locals) {
          emailError = await trySend(
            reply,
            email,
            inviteEmail(t, {
              site: reply.locals.siteName,
              inviter: currentUser(request).name,
              role: created.invite.role,
              link,
              days: INVITE_TTL / DAY,
            }),
          );
          emailed = emailError === null;
        }
        return renderList(request, reply, {
          handout: { kind: 'invite', link, recipient: email, emailed, emailError },
        });
      },
    );

    app.post('/users/invites/:inviteId/revoke', async (request, reply) => {
      deps.users.revokeInvite(currentUser(request), inviteIdParam.parse(request.params).inviteId);
      setFlash(reply, 'users.inviteRevoked');
      return reply.redirect('/admin/users', 303);
    });

    app.post('/users/:id/role', async (request, reply) => {
      const { id } = userIdParam.parse(request.params);
      deps.users.changeRole(currentUser(request), id, roleForm.parse(request.body).role);
      setFlash(reply, 'users.roleChanged');
      return reply.redirect('/admin/users', 303);
    });

    app.get('/users/:id/remove', async (request, reply) => {
      const user = deps.users.get(currentUser(request), userIdParam.parse(request.params).id);
      return reply.view('admin/users/remove.eta', { person: user });
    });

    app.post('/users/:id/remove', async (request, reply) => {
      deps.users.remove(currentUser(request), userIdParam.parse(request.params).id);
      setFlash(reply, 'users.removed');
      return reply.redirect('/admin/users', 303);
    });

    app.post(
      '/users/:id/reset-link',
      { config: { rateLimit: { max: 30, timeWindow: '1 hour' } } },
      async (request, reply) => {
        const { user, token } = deps.users.createResetLink(
          currentUser(request),
          userIdParam.parse(request.params).id,
        );
        const link = `${siteOrigin(request, deps.publicUrl)}/admin/reset?token=${token}`;
        const t = reply.locals?.t;
        let emailed = false;
        let emailError: string | null = null;
        if (deps.email.isConfigured() && t && reply.locals) {
          emailError = await trySend(
            reply,
            user.email,
            resetEmail(t, {
              site: reply.locals.siteName,
              link,
              hours: ADMIN_RESET_TTL / HOUR,
            }),
          );
          emailed = emailError === null;
        }
        return renderList(request, reply, {
          handout: { kind: 'reset', link, recipient: user.name, emailed, emailError },
        });
      },
    );
  };
}
