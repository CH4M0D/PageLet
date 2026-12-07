/**
 * Search for readers: results only ever include pages the reader may see,
 * because every hit is checked against the public service's visible pages.
 */
import { escapeHtml } from '../../shared/html.js';
import type { Clock } from '../../shared/time.js';
import type { PublicService, Reader } from '../../web/public.service.js';
import {
  MATCH_END,
  MATCH_START,
  toMatchQuery,
  type SearchRepository,
} from './search.repository.js';

export const SEARCH_QUERY_MAX = 200;
export const SEARCH_LIMIT = 20;

export interface SearchResult {
  id: number;
  title: string;
  href: string;
  spaceTitle: string;
  /** Escaped excerpt with <mark> around the matches. Safe to output as HTML. */
  snippetHtml: string;
}

export interface SearchService {
  search(reader: Reader, input: string, limit?: number): SearchResult[];
}

/** Escapes the snippet, then turns the match markers into <mark>. */
export function snippetToHtml(snippet: string): string {
  return escapeHtml(snippet).replaceAll(MATCH_START, '<mark>').replaceAll(MATCH_END, '</mark>');
}

export function createSearchService(deps: {
  repository: SearchRepository;
  publicSite: PublicService;
  clock: Clock;
}): SearchService {
  return {
    search(reader, input, limit = SEARCH_LIMIT) {
      const match = toMatchQuery(input.slice(0, SEARCH_QUERY_MAX));
      if (!match) return [];
      const visible = deps.publicSite.visible(reader);
      // Ask for extra hits: some may belong to pages this reader can't see.
      return deps.repository
        .search(match, deps.clock(), limit * 4)
        .flatMap((hit) => {
          const page = visible.get(hit.id);
          if (!page) return [];
          return [
            {
              id: page.id,
              title: page.title,
              href: page.href,
              spaceTitle: page.space.title,
              snippetHtml: snippetToHtml(hit.snippet),
            },
          ];
        })
        .slice(0, limit);
    },
  };
}
