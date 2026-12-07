/**
 * "Preview": the saved draft in the public site's own layout, exactly as
 * readers would get it after publishing, with a banner saying it isn't live.
 * Signed-in users only (it sits under /admin) and never indexed or cached.
 */
import type { FastifyPluginAsync } from 'fastify';
import { flattenTree } from '../../shared/tree.js';
import { pageHref, type PublicService } from '../../web/public.service.js';
import type { TagsService } from '../tags/tags.service.js';
import { idParam } from '../spaces/spaces.schemas.js';
import type { SpacesService } from '../spaces/spaces.service.js';
import type { PagesService } from './pages.service.js';

export function previewRoutes(deps: {
  pages: PagesService;
  spaces: SpacesService;
  tags: TagsService;
  publicSite: PublicService;
}): FastifyPluginAsync {
  const { pages } = deps;
  const reader = { signedIn: true };

  return async (app) => {
    app.get('/pages/:id/preview', async (request, reply) => {
      const page = pages.get(idParam.parse(request.params).id);
      const space = deps.spaces.get(page.spaceId);
      const rendered = pages.renderDraft(page.id);
      // Breadcrumbs follow the page's place in the tree, published or not.
      const all = flattenTree(pages.tree(space.id));
      const node = all.find((n) => n.id === page.id);
      const breadcrumbs = (node?.path ?? [])
        .slice(0, -1)
        .map((_, i, path) => all.find((n) => n.path.join('/') === path.slice(0, i + 1).join('/')))
        .filter((n) => n !== undefined);

      return reply.view('web/page.eta', {
        space,
        // The sidebar shows what readers see today.
        tree: deps.publicSite.space(reader, space.slug)?.tree ?? [],
        spaces: deps.publicSite.spaces(reader),
        currentSpace: space,
        page: {
          ...page,
          publishedTitle: page.title,
          publishedDescription: page.description,
          publishedAt: page.draftUpdatedAt,
          readingMinutes: rendered.readingMinutes,
        },
        html: rendered.html,
        toc: rendered.toc,
        breadcrumbs,
        previous: undefined,
        next: undefined,
        tags: deps.tags.forPage(page.id),
        href: (n: { path: string[] }) => pageHref(space, n),
        preview: { pageId: page.id },
        noindex: true,
        noCanonical: true,
      });
    });
  };
}
