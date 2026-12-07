/**
 * The spaces, pages and public services wired on a fresh database, for
 * tests that exercise content rules directly rather than through HTTP.
 * Mirrors the wiring in src/app.ts.
 */
import { serverHighlighter } from '../../src/content/highlight.server.js';
import { renderLabels } from '../../src/content/labels.js';
import type { Db } from '../../src/db/connection.js';
import { createPagesRepository } from '../../src/modules/pages/pages.repository.js';
import { createPagesService } from '../../src/modules/pages/pages.service.js';
import { createRedirectsRepository } from '../../src/modules/redirects/redirects.repository.js';
import { createRedirectsService } from '../../src/modules/redirects/redirects.service.js';
import { createRevisionsRepository } from '../../src/modules/revisions/revisions.repository.js';
import { createSearchRepository } from '../../src/modules/search/search.repository.js';
import { createSearchService } from '../../src/modules/search/search.service.js';
import { createSpacesRepository } from '../../src/modules/spaces/spaces.repository.js';
import { createTagsRepository } from '../../src/modules/tags/tags.repository.js';
import { createTagsService } from '../../src/modules/tags/tags.service.js';
import { createSpacesService } from '../../src/modules/spaces/spaces.service.js';
import { fixedClock } from '../../src/shared/time.js';
import type { Actor } from '../../src/shared/types.js';
import { createPublicService } from '../../src/web/public.service.js';
import { createTestDb, createUser, START_TIME } from './app.js';

/**
 * Pass `on` to add content to a test app's own database (its owner signs in
 * as owner@example.com with the password "xxxxxxxxxxxx").
 */
export async function createContent(on?: { db: Db; clock: ReturnType<typeof fixedClock> }) {
  const db: Db = on?.db ?? (await createTestDb());
  const clock = on?.clock ?? fixedClock(START_TIME);
  const owner = await createUser(db, {
    email: 'owner@example.com',
    password: 'x'.repeat(12),
    role: 'owner',
  });
  const editor = await createUser(db, { email: 'editor@example.com', password: 'x'.repeat(12) });
  const spacesRepository = createSpacesRepository(db);
  const pagesRepository = createPagesRepository(db);
  const revisions = createRevisionsRepository(db);
  const redirects = createRedirectsService({
    repository: createRedirectsRepository(db),
    spaces: spacesRepository,
    pages: pagesRepository,
    clock,
  });
  const spaces = createSpacesService({ repository: spacesRepository, redirects, clock });
  const pages = createPagesService({
    db,
    repository: pagesRepository,
    spaces: spacesRepository,
    revisions,
    redirects,
    renderLabels: () => renderLabels('en'),
    highlight: serverHighlighter(),
    clock,
  });
  const publicSite = createPublicService({
    spaces: spacesRepository,
    pages: pagesRepository,
    redirects,
    clock,
  });

  const search = createSearchService({
    repository: createSearchRepository(db),
    publicSite,
    clock,
  });
  const tags = createTagsService({ repository: createTagsRepository(db), publicSite });

  const ownerActor: Actor = { id: owner.id, role: 'owner' };
  const editorActor: Actor = { id: editor.id, role: 'editor' };

  /** Creates a space with sensible defaults. */
  const space = (title: string, extra: { slug?: string; visibility?: 'public' | 'private' } = {}) =>
    spaces.create(ownerActor, {
      title,
      slug: extra.slug ?? '',
      description: '',
      icon: '',
      visibility: extra.visibility ?? 'public',
    });

  /** Creates a page, optionally with a paragraph of text, and publishes it unless told not to. */
  const page = (
    spaceId: number,
    title: string,
    options: { parentId?: number | null; publish?: boolean; text?: string } = {},
  ): number => {
    const id = pages.create(ownerActor, { spaceId, parentId: options.parentId ?? null, title });
    if (options.text) {
      pages.saveDraft(ownerActor, id, {
        title,
        description: '',
        doc: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: options.text }] }],
        },
      });
    }
    if (options.publish ?? true) pages.publish(ownerActor, id);
    return id;
  };

  return {
    db,
    clock,
    spaces,
    pages,
    revisions,
    redirects,
    publicSite,
    search,
    tags,
    owner: ownerActor,
    editor: editorActor,
    space,
    page,
  };
}
