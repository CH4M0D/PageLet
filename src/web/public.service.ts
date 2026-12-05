/**
 * What readers may see, and nothing more.
 *
 * Rules:
 *  - a page is visible when it's published and not scheduled for later
 *    (VISIBLE in pages.repository)
 *  - a page under a hidden parent is hidden too (buildTree drops orphans)
 *  - private spaces exist only for signed-in users; anyone else gets the
 *    same 404 as for a space that doesn't exist, so names don't leak
 */
import type { TocEntry } from '../content/types.js';
import type { Page, PagesRepository, VisiblePage } from '../modules/pages/pages.repository.js';
import type { RedirectsService } from '../modules/redirects/redirects.service.js';
import type { Space, SpacesRepository } from '../modules/spaces/spaces.repository.js';
import type { Clock } from '../shared/time.js';
import { buildTree, findByPath, flattenTree, type TreeNode } from '../shared/tree.js';

export type PublicNode = TreeNode<VisiblePage>;

export interface Reader {
  signedIn: boolean;
}

export interface SpaceView {
  space: Space;
  tree: PublicNode[];
}

export interface PageView extends SpaceView {
  node: PublicNode;
  page: Page;
  html: string;
  toc: TocEntry[];
  /** Ancestors, top first, not including the page itself. */
  breadcrumbs: PublicNode[];
  previous: PublicNode | undefined;
  next: PublicNode | undefined;
}

export interface PublicService {
  spaces(reader: Reader): Space[];
  space(reader: Reader, slug: string): SpaceView | undefined;
  page(reader: Reader, spaceSlug: string, slugs: readonly string[]): PageView | undefined;
  latest(reader: Reader, limit: number): (VisiblePage & { space: Space; href: string })[];
  /** Where an old URL now lives, if it still points at a page the reader may see. */
  redirect(reader: Reader, path: string): string | undefined;
}

export const pageHref = (space: Space, node: { path: readonly string[] }): string =>
  `/${[space.slug, ...node.path].join('/')}`;

function parseToc(json: string | null): TocEntry[] {
  if (!json) return [];
  try {
    const value: unknown = JSON.parse(json);
    return Array.isArray(value) ? (value as TocEntry[]) : [];
  } catch {
    return [];
  }
}

export function createPublicService(deps: {
  spaces: SpacesRepository;
  pages: PagesRepository;
  redirects: RedirectsService;
  clock: Clock;
}): PublicService {
  const readable = (reader: Reader, space: Space | undefined): space is Space =>
    space !== undefined && (space.visibility === 'public' || reader.signedIn);

  const spaceView = (reader: Reader, space: Space | undefined): SpaceView | undefined => {
    if (!readable(reader, space)) return undefined;
    return { space, tree: buildTree(deps.pages.listVisibleForSpace(space.id, deps.clock())) };
  };

  const service: PublicService = {
    spaces: (reader) => deps.spaces.list().filter((space) => readable(reader, space)),

    space: (reader, slug) => spaceView(reader, deps.spaces.findBySlug(slug)),

    page(reader, spaceSlug, slugs) {
      const view = spaceView(reader, deps.spaces.findBySlug(spaceSlug));
      if (!view || slugs.length === 0) return undefined;
      const node = findByPath(view.tree, slugs);
      const page = node && deps.pages.findById(node.id);
      // An empty published page has html '' (valid); null means never rendered.
      if (!node || page?.publishedHtml == null) return undefined;

      const order = flattenTree(view.tree);
      const index = order.findIndex((n) => n.id === node.id);
      const breadcrumbs = node.path
        .slice(0, -1)
        .map((_, i) => findByPath(view.tree, node.path.slice(0, i + 1)))
        .filter((n): n is PublicNode => n !== undefined);
      return {
        ...view,
        node,
        page,
        html: page.publishedHtml,
        toc: parseToc(page.tocJson),
        breadcrumbs,
        previous: order[index - 1],
        next: order[index + 1],
      };
    },

    latest(reader, limit) {
      const spaces = service.spaces(reader);
      const byId = new Map(spaces.map((space) => [space.id, space]));
      // Paths need each page's ancestors, so they come from the visible tree.
      const paths = new Map<number, string>();
      for (const space of spaces) {
        for (const node of flattenTree(
          buildTree(deps.pages.listVisibleForSpace(space.id, deps.clock())),
        )) {
          paths.set(node.id, pageHref(space, node));
        }
      }
      return deps.pages
        .latestVisible([...byId.keys()], limit * 2, deps.clock())
        .flatMap((page) => {
          const space = byId.get(page.spaceId);
          const href = paths.get(page.id);
          // Skips pages hidden by a draft parent.
          return space && href ? [{ ...page, space, href }] : [];
        })
        .slice(0, limit);
    },

    redirect(reader, path) {
      const pageId = deps.redirects.resolve(path);
      const page = pageId === undefined ? undefined : deps.pages.findById(pageId);
      if (!page) return undefined;
      const view = spaceView(reader, deps.spaces.findById(page.spaceId));
      const node = view && flattenTree(view.tree).find((n) => n.id === page.id);
      if (!view || !node) return undefined;
      const target = pageHref(view.space, node);
      return target === path ? undefined : target;
    },
  };
  return service;
}
