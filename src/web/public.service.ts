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

/** A page the reader may see, with its space and address. */
export interface VisibleEntry extends VisiblePage {
  space: Space;
  href: string;
}

export interface HomeView {
  spaces: Space[];
  spaceCards: { space: Space; pages: number }[];
  latest: VisibleEntry[];
}

export interface PublicService {
  spaces(reader: Reader): Space[];
  /**
   * Every page the reader may see, by id. The one source for search, tags,
   * the sitemap and the feed, so none of them can show a hidden page.
   */
  visible(reader: Reader): Map<number, VisibleEntry>;
  space(reader: Reader, slug: string): SpaceView | undefined;
  page(reader: Reader, spaceSlug: string, slugs: readonly string[]): PageView | undefined;
  latest(reader: Reader, limit: number): VisibleEntry[];
  /** What the home page shows: the sections with their page counts, and the latest pages. */
  home(reader: Reader, latestCount: number): HomeView;
  /** Whether the reader may see this page (published, readable space, no hidden parent). */
  canSee(reader: Reader, pageId: number): boolean;
  /** Where an old URL now lives, if it still points at a page the reader may see. */
  redirect(reader: Reader, path: string): string | undefined;
}

/** Page cards on the home page: three or four full rows on a wide screen. */
export const HOME_LATEST = 12;

const newestFirst = (entries: VisibleEntry[]): VisibleEntry[] =>
  entries.sort((a, b) => b.publishedAt - a.publishedAt || b.id - a.id);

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

    visible(reader) {
      const entries = new Map<number, VisibleEntry>();
      // Built from each space's visible tree: that drops pages under a
      // hidden parent, and gives every page its full path.
      for (const space of service.spaces(reader)) {
        const tree = buildTree(deps.pages.listVisibleForSpace(space.id, deps.clock()));
        for (const node of flattenTree(tree)) {
          const { children: _children, path: _path, ...page } = node;
          entries.set(node.id, { ...page, space, href: pageHref(space, node) });
        }
      }
      return entries;
    },

    latest(reader, limit) {
      return newestFirst([...service.visible(reader).values()]).slice(0, limit);
    },

    home(reader, latestCount) {
      const spaces = service.spaces(reader);
      const entries = [...service.visible(reader).values()];
      const counts = new Map<number, number>();
      for (const entry of entries) {
        counts.set(entry.space.id, (counts.get(entry.space.id) ?? 0) + 1);
      }
      return {
        spaces,
        spaceCards: spaces.map((space) => ({ space, pages: counts.get(space.id) ?? 0 })),
        latest: newestFirst(entries).slice(0, latestCount),
      };
    },

    canSee(reader, pageId) {
      const page = deps.pages.findById(pageId);
      const view = page && spaceView(reader, deps.spaces.findById(page.spaceId));
      return view !== undefined && flattenTree(view.tree).some((node) => node.id === pageId);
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
