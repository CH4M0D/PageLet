/**
 * The one status an editor sees for a page, worked out from its columns.
 */
import type { PageSummary } from './pages.repository.js';

export type PageState = 'draft' | 'published' | 'changes' | 'scheduled';

export function pageState(page: PageSummary, now: number): PageState {
  if (page.status === 'draft') return 'draft';
  if (page.publishAt !== null && page.publishAt > now) return 'scheduled';
  // Saving the draft or details after publishing moves draftUpdatedAt past publishedAt.
  if (page.publishedAt !== null && page.draftUpdatedAt > page.publishedAt) return 'changes';
  return 'published';
}
