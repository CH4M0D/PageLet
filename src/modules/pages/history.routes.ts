/**
 * A page's history: every published (or scheduled) version, each viewable
 * and restorable. Restoring puts the old version into the draft and opens
 * the editor; readers see it only after it is published again.
 */
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

import { setFlash } from '../../shared/flash.js';
import type { Clock } from '../../shared/time.js';
import { currentUser } from '../auth/session.js';
import { REVISIONS_KEPT } from '../revisions/revisions.repository.js';
import { idParam } from '../spaces/spaces.schemas.js';
import type { SpacesService } from '../spaces/spaces.service.js';
import { pageState } from './page-state.js';
import type { PagesService } from './pages.service.js';

const revisionParams = z.object({
  id: z.coerce.number().int().positive(),
  revisionId: z.coerce.number().int().positive(),
});

export function historyRoutes(deps: {
  pages: PagesService;
  spaces: SpacesService;
  clock: Clock;
}): FastifyPluginAsync {
  const { pages } = deps;

  return async (app) => {
    app.get('/pages/:id/history', async (request, reply) => {
      const page = pages.get(idParam.parse(request.params).id);
      const state = pageState(page, deps.clock());
      return reply.view('admin/pages/history.eta', {
        page,
        space: deps.spaces.get(page.spaceId),
        revisions: pages.history(page.id),
        // The newest version is what readers see (or will see), unless the page was unpublished.
        current: state === 'draft' ? null : state === 'scheduled' ? 'scheduled' : 'live',
        kept: REVISIONS_KEPT,
      });
    });

    app.get('/pages/:id/history/:revisionId', async (request, reply) => {
      const params = revisionParams.parse(request.params);
      const page = pages.get(params.id);
      const revision = pages.revision(page.id, params.revisionId);
      return reply.view('admin/pages/revision.eta', {
        page,
        revision,
        html: pages.renderRevision(revision),
      });
    });

    app.post('/pages/:id/history/:revisionId/restore', async (request, reply) => {
      const params = revisionParams.parse(request.params);
      pages.restore(currentUser(request), params.id, params.revisionId);
      setFlash(reply, 'history.restored');
      return reply.redirect(`/admin/pages/${params.id}/edit`, 303);
    });
  };
}
