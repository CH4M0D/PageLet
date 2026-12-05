/**
 * Admin screens for spaces: list, create, edit, reorder and delete.
 * Registered inside the admin area, so every route has a signed-in user.
 */
import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { z } from 'zod';
import { AppError } from '../../shared/errors.js';
import { setFlash } from '../../shared/flash.js';
import { fieldErrors, keepValues, type FieldErrors } from '../../shared/forms.js';
import { can } from '../auth/permissions.js';
import { currentUser } from '../auth/session.js';
import { idParam, reorderBody, spaceForm } from './spaces.schemas.js';
import type { Space } from './spaces.repository.js';
import type { SpacesService } from './spaces.service.js';

const moveForm = z.object({ direction: z.enum(['up', 'down']) });

interface FormState {
  space?: Space;
  values: Record<string, string>;
  errors?: FieldErrors;
}

const valuesOf = (space: Space): Record<string, string> => ({
  title: space.title,
  slug: space.slug,
  description: space.description,
  icon: space.icon ?? '',
  visibility: space.visibility,
});

export function spacesRoutes(deps: { spaces: SpacesService }): FastifyPluginAsync {
  const { spaces } = deps;

  const renderForm = (reply: FastifyReply, state: FormState) =>
    reply.status(state.errors ? 400 : 200).view('admin/spaces/form.eta', {
      space: state.space ?? null,
      values: state.values,
      errors: state.errors ?? {},
      canDelete: reply.locals?.user ? can(reply.locals.user.role, 'spaces.delete') : false,
    });

  /** Validates the form; on a problem re-renders it with messages next to the fields. */
  const save = async (
    body: unknown,
    reply: FastifyReply,
    space: Space | undefined,
    persist: (input: z.infer<typeof spaceForm>) => Space,
  ): Promise<Space | undefined> => {
    const t = reply.locals?.t;
    const values = keepValues(body);
    const parsed = spaceForm.safeParse(body);
    if (!parsed.success) {
      await renderForm(reply, {
        ...(space && { space }),
        values,
        errors: t ? fieldErrors(parsed.error, t) : {},
      });
      return undefined;
    }
    try {
      return persist(parsed.data);
    } catch (error) {
      if (error instanceof AppError && error.messageKey.startsWith('spaces.errors.') && t) {
        await renderForm(reply, {
          ...(space && { space }),
          values,
          errors: { slug: t(error.messageKey) },
        });
        return undefined;
      }
      throw error;
    }
  };

  return async (app) => {
    app.get('/spaces', async (_request, reply) => {
      const counts = spaces.pageCounts();
      return reply.view('admin/spaces/list.eta', {
        spaces: spaces.list().map((space) => ({ ...space, pageCount: counts.get(space.id) ?? 0 })),
      });
    });

    app.get('/spaces/new', async (_request, reply) =>
      renderForm(reply, { values: { visibility: 'public' } }),
    );

    app.post('/spaces', async (request, reply) => {
      const user = currentUser(request);
      const space = await save(request.body, reply, undefined, (input) =>
        spaces.create(user, input),
      );
      if (!space) return reply;
      setFlash(reply, 'spaces.created');
      return reply.redirect(`/admin/spaces/${space.id}/pages`, 303);
    });

    app.get('/spaces/:id', async (request, reply) => {
      const space = spaces.get(idParam.parse(request.params).id);
      return renderForm(reply, { space, values: valuesOf(space) });
    });

    app.post('/spaces/:id', async (request, reply) => {
      const user = currentUser(request);
      const space = spaces.get(idParam.parse(request.params).id);
      const saved = await save(request.body, reply, space, (input) =>
        spaces.update(user, space.id, input),
      );
      if (!saved) return reply;
      setFlash(reply, 'spaces.saved');
      return reply.redirect(`/admin/spaces/${space.id}`, 303);
    });

    app.post('/spaces/:id/move', async (request, reply) => {
      const user = currentUser(request);
      const { id } = idParam.parse(request.params);
      const { direction } = moveForm.parse(request.body);
      const ids = spaces.list().map((space) => space.id);
      const index = ids.indexOf(id);
      const swapWith = direction === 'up' ? index - 1 : index + 1;
      const neighbour = ids[swapWith];
      // No neighbour means it's already first or last: nothing to do.
      if (index !== -1 && neighbour !== undefined) {
        ids[index] = neighbour;
        ids[swapWith] = id;
        spaces.reorder(user, ids);
      }
      return reply.redirect('/admin/spaces', 303);
    });

    app.get('/spaces/:id/delete', async (request, reply) => {
      const space = spaces.get(idParam.parse(request.params).id);
      return reply.view('admin/spaces/delete.eta', {
        space,
        pageCount: spaces.pageCounts().get(space.id) ?? 0,
      });
    });

    app.post('/spaces/:id/delete', async (request, reply) => {
      spaces.delete(currentUser(request), idParam.parse(request.params).id);
      setFlash(reply, 'spaces.deleted');
      return reply.redirect('/admin/spaces', 303);
    });

    // JSON, for drag-and-drop reordering.
    app.post('/api/spaces/reorder', async (request) => {
      spaces.reorder(currentUser(request), reorderBody.parse(request.body).ids);
      return { ok: true };
    });
  };
}
