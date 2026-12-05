/**
 * Keeps old links working. Any change that can alter page URLs (renaming a
 * page, moving it, renaming a space) runs inside `track`, which compares
 * every published page's path before and after, and saves a redirect from
 * each old path to the page.
 *
 * Comparing whole snapshots is simpler and safer than working out which
 * descendants a change affects: renaming a parent changes all its children's
 * URLs, and this catches them without special cases.
 */
import type { Clock } from '../../shared/time.js';
import { buildTree, flattenTree } from '../../shared/tree.js';
import type { PagesRepository } from '../pages/pages.repository.js';
import type { SpacesRepository } from '../spaces/spaces.repository.js';
import type { RedirectsRepository } from './redirects.repository.js';

export interface RedirectsService {
  /** Runs `change` and records redirects for published pages in these spaces whose path changed. */
  track<T>(spaceIds: readonly number[], change: () => T): T;
  /** The page an old path points to, if any. */
  resolve(path: string): number | undefined;
}

export function createRedirectsService(deps: {
  repository: RedirectsRepository;
  spaces: SpacesRepository;
  pages: PagesRepository;
  clock: Clock;
}): RedirectsService {
  const publishedPaths = (spaceIds: readonly number[]): Map<number, string> => {
    const paths = new Map<number, string>();
    for (const spaceId of spaceIds) {
      const space = deps.spaces.findById(spaceId);
      if (!space) continue;
      for (const node of flattenTree(buildTree(deps.pages.listForSpace(spaceId)))) {
        // Drafts were never public, so their old paths need no redirect.
        if (node.status === 'published')
          paths.set(node.id, `/${[space.slug, ...node.path].join('/')}`);
      }
    }
    return paths;
  };

  return {
    track(spaceIds, change) {
      const before = publishedPaths(spaceIds);
      const result = change();
      const after = publishedPaths(spaceIds);
      const now = deps.clock();
      for (const [pageId, oldPath] of before) {
        const newPath = after.get(pageId);
        if (newPath !== undefined && newPath !== oldPath)
          deps.repository.save(oldPath, pageId, now);
      }
      return result;
    },
    resolve: (path) => deps.repository.find(path),
  };
}
