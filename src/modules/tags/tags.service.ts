/**
 * Tags: short labels on pages ("linux", "web basics"), each with a public
 * list at /tags/<slug>.
 *
 * Tags are page details, like the address: they change as soon as they're
 * saved, not when the page is next published.
 */
import { slugify } from '../../shared/slug.js';
import type { Actor } from '../../shared/types.js';
import type { PublicService, Reader, VisibleEntry } from '../../web/public.service.js';
import { assertCan } from '../auth/permissions.js';
import type { Tag, TagsRepository } from './tags.repository.js';

export const TAGS_PER_PAGE = 10;
export const TAG_NAME_MAX = 40;

export interface TagView {
  tag: Tag;
  pages: VisibleEntry[];
}

export interface TagsService {
  forPage(pageId: number): Tag[];
  setForPage(actor: Actor, pageId: number, input: string): void;
  /** A tag and the pages the reader may see with it; undefined if there are none. */
  publicTag(reader: Reader, slug: string): TagView | undefined;
}

/**
 * "Linux, web basics,linux" → [Linux, web basics]: comma-separated, trimmed,
 * duplicates (by address) dropped, at most TAGS_PER_PAGE.
 */
export function parseTags(input: string): { name: string; slug: string }[] {
  const seen = new Set<string>();
  const tags: { name: string; slug: string }[] = [];
  for (const raw of input.split(',')) {
    const name = raw.trim().replace(/\s+/g, ' ').slice(0, TAG_NAME_MAX);
    const slug = slugify(name, '');
    if (!slug || seen.has(slug)) continue;
    seen.add(slug);
    tags.push({ name, slug });
    if (tags.length === TAGS_PER_PAGE) break;
  }
  return tags;
}

export function createTagsService(deps: {
  repository: TagsRepository;
  publicSite: PublicService;
}): TagsService {
  return {
    forPage: (pageId) => deps.repository.forPage(pageId),

    setForPage(actor, pageId, input) {
      assertCan(actor, 'content.edit');
      deps.repository.setForPage(pageId, parseTags(input));
    },

    publicTag(reader, slug) {
      const tag = deps.repository.findBySlug(slug);
      if (!tag) return undefined;
      const visible = deps.publicSite.visible(reader);
      const pages = deps.repository
        .pageIds(tag.id)
        .flatMap((id) => {
          const page = visible.get(id);
          return page ? [page] : [];
        })
        .sort((a, b) => a.title.localeCompare(b.title));
      // A tag used only on drafts or private pages doesn't exist for this reader.
      return pages.length > 0 ? { tag, pages } : undefined;
    },
  };
}
