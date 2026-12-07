/**
 * The block editor: the editing screen, plus the JSON endpoints its script
 * calls to autosave, publish and unpublish. All state-changing calls need
 * the CSRF header (checked for every request in session.ts).
 */
import type { FastifyPluginAsync } from 'fastify';
import { editorLabels } from '../../admin/editor-labels.js';
import { CODE_LANGUAGES } from '../../content/blocks/code-block.js';
import { parseDocument } from '../../content/schema.js';
import type { Clock } from '../../shared/time.js';
import { flattenTree } from '../../shared/tree.js';
import { currentUser } from '../auth/session.js';
import { idParam } from '../spaces/spaces.schemas.js';
import type { SpacesService } from '../spaces/spaces.service.js';
import { pageState } from './page-state.js';
import { draftBody, scheduleBody } from './pages.schemas.js';
import type { PagesService } from './pages.service.js';

export function editorRoutes(deps: {
  pages: PagesService;
  spaces: SpacesService;
  clock: Clock;
}): FastifyPluginAsync {
  const { pages, spaces } = deps;

  /** What the editor needs to show the page's status after a change. */
  const status = (id: number) => {
    const page = pages.get(id);
    return {
      state: pageState(page, deps.clock()),
      version: page.draftUpdatedAt,
      publishAt: page.publishAt,
    };
  };

  return async (app) => {
    app.get('/pages/:id/edit', async (request, reply) => {
      const page = pages.get(idParam.parse(request.params).id);
      const space = spaces.get(page.spaceId);
      const node = flattenTree(pages.tree(space.id)).find((n) => n.id === page.id);
      const t = reply.locals?.t;
      return reply.view('admin/pages/edit.eta', {
        page,
        space,
        state: pageState(page, deps.clock()),
        publicPath: `/${[space.slug, ...(node?.path ?? [page.slug])].join('/')}`,
        // Sent cleaned, so the editor never loads content the renderer would refuse.
        doc: JSON.stringify(parseDocument(page.draftJson)),
        labels: JSON.stringify(t ? editorLabels(t) : {}),
        stateLabels: JSON.stringify(
          t
            ? {
                draft: t('pages.status.draft'),
                published: t('pages.status.published'),
                changes: t('pages.status.changes'),
                scheduled: t('pages.status.scheduled'),
              }
            : {},
        ),
        languages: JSON.stringify(CODE_LANGUAGES),
      });
    });

    app.put('/api/pages/:id/draft', async (request) => {
      const { id } = idParam.parse(request.params);
      pages.saveDraft(currentUser(request), id, draftBody.parse(request.body));
      return status(id);
    });

    app.post('/api/pages/:id/publish', async (request) => {
      const { id } = idParam.parse(request.params);
      pages.publish(currentUser(request), id);
      return status(id);
    });

    app.post('/api/pages/:id/schedule', async (request) => {
      const { id } = idParam.parse(request.params);
      pages.schedule(currentUser(request), id, scheduleBody.parse(request.body).at);
      return status(id);
    });

    app.post('/api/pages/:id/unpublish', async (request) => {
      const { id } = idParam.parse(request.params);
      pages.unpublish(currentUser(request), id);
      return status(id);
    });
  };
}
