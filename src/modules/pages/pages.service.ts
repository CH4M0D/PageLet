/**
 * Pages: create, edit details, move within the tree, publish and delete.
 *
 * Rules kept here (not in routes):
 *  - slugs are unique among siblings; new and moved pages get "-2", "-3"…
 *    instead of failing, while a slug typed by hand must be free
 *  - a page can't move under itself or into another space
 *  - sibling positions stay 0, 1, 2… after every change
 *  - URL changes to published pages leave redirects behind (see redirects.service)
 *  - publishing (now or scheduled) renders the draft once and saves a revision
 *  - a live page can't be scheduled, so it is never hidden by mistake
 *  - restoring a revision makes it the draft; readers see it only once published
 */
import { renderDocument } from '../../content/render.js';
import { parseDocument } from '../../content/schema.js';
import type { DocNode, Highlighter, RenderLabels } from '../../content/types.js';
import type { Db } from '../../db/connection.js';
import { badRequest, conflict, notFound } from '../../shared/errors.js';
import { slugify, uniqueSlug } from '../../shared/slug.js';
import { DAY, type Clock } from '../../shared/time.js';
import { buildTree, subtreeIds, type TreeNode } from '../../shared/tree.js';
import type { Actor } from '../../shared/types.js';
import { assertCan } from '../auth/permissions.js';
import type { RedirectsService } from '../redirects/redirects.service.js';
import type {
  Revision,
  RevisionSummary,
  RevisionsRepository,
} from '../revisions/revisions.repository.js';
import type { SpacesRepository } from '../spaces/spaces.repository.js';
import { MEDIA_SRC } from '../../content/media-refs.js';
import { pageState } from './page-state.js';
import type { Page, PageSummary, PagesRepository } from './pages.repository.js';
import type { DraftInput, MoveInput, Nudge, PageMetaInput } from './pages.schemas.js';

export interface PagesService {
  get(id: number): Page;
  tree(spaceId: number): TreeNode<PageSummary>[];
  create(actor: Actor, input: { spaceId: number; parentId: number | null; title: string }): number;
  updateMeta(actor: Actor, id: number, input: PageMetaInput): void;
  /**
   * Saves the editor's title, description and content. Pass `baseVersion`
   * (the draftUpdatedAt the editor loaded) to refuse overwriting changes
   * made elsewhere since then. Returns the new version.
   */
  saveDraft(actor: Actor, id: number, input: DraftInput): number;
  /** Renders the draft without publishing it, for the admin preview. */
  renderDraft(id: number): ReturnType<typeof renderDocument>;
  publish(actor: Actor, id: number): void;
  /**
   * Renders the draft now and makes it visible from `at` on. Refused for a
   * page readers can already see, so a live page is never hidden by mistake.
   */
  schedule(actor: Actor, id: number, at: number): void;
  unpublish(actor: Actor, id: number): void;
  /** Published versions of a page, newest first. */
  history(id: number): RevisionSummary[];
  /** One published version of a page. */
  revision(pageId: number, revisionId: number): Revision;
  /** A published version rendered as readers saw it, for the history screen. */
  renderRevision(revision: Revision): string;
  /** Makes an old version the draft again (it isn't published until you publish). */
  restore(actor: Actor, pageId: number, revisionId: number): void;
  /**
   * Creates draft pages with the given content (e.g. Markdown files), side
   * by side under `parentId`: all of them or, on any error, none.
   */
  importPages(
    actor: Actor,
    target: { spaceId: number; parentId: number | null },
    items: readonly { title: string; description: string; doc: DocNode }[],
  ): number[];
  move(actor: Actor, input: MoveInput): void;
  nudge(actor: Actor, id: number, direction: Nudge): void;
  delete(actor: Actor, id: number): void;
}

export interface PagesServiceDeps {
  db: Db;
  repository: PagesRepository;
  spaces: SpacesRepository;
  revisions: RevisionsRepository;
  redirects: RedirectsService;
  /** Labels in the site's current language; read at publish time. */
  renderLabels: () => RenderLabels;
  /** Colours code blocks; without it they render plain. */
  highlight?: Highlighter;
  /**
   * Records which uploaded images a page uses (draft and published), so the
   * media library can warn before deleting one. Runs inside the save.
   */
  trackMedia?: (pageId: number, docs: PageMediaUse) => void;
  /** Whether an uploaded file with this name exists (feature images must). */
  mediaExists?: (filename: string) => boolean;
  clock: Clock;
}

/** What a page uses, for the media library: its content and its feature image. */
export interface PageMediaUse {
  draft: string | null;
  published: string | null;
  draftImage: string | null;
  publishedImage: string | null;
}

/** /media/<file> → <file>. */
const imageFile = (src: string): string => MEDIA_SRC.exec(src)?.[1] ?? '';

/** How far ahead a page can be scheduled: about two years. */
export const SCHEDULE_MAX_AHEAD = 731 * DAY;

const byPosition = (a: PageSummary, b: PageSummary): number =>
  a.position - b.position || a.id - b.id;

export function createPagesService(deps: PagesServiceDeps): PagesService {
  const { repository: pages, db } = deps;

  const renderOptions = () => ({ labels: deps.renderLabels(), highlight: deps.highlight });

  const get = (id: number): Page => {
    const page = pages.findById(id);
    if (!page) throw notFound();
    return page;
  };

  const siblingsOf = (spaceId: number, parentId: number | null): PageSummary[] =>
    pages
      .listForSpace(spaceId)
      .filter((row) => row.parentId === parentId)
      .sort(byPosition);

  const reindex = (spaceId: number, parentId: number | null): void => {
    siblingsOf(spaceId, parentId).forEach((row, index) => {
      if (row.position !== index) pages.setPosition(row.id, index);
    });
  };

  const assertParent = (spaceId: number, parentId: number | null): void => {
    if (parentId === null) return;
    const parent = pages.findById(parentId);
    if (parent?.spaceId !== spaceId) throw badRequest('pages.errors.badParent');
  };

  const move = (actor: Actor, input: MoveInput): void => {
    assertCan(actor, 'content.edit');
    const page = get(input.id);
    const { spaceId } = page;
    assertParent(spaceId, input.parentId);
    if (
      input.parentId !== null &&
      subtreeIds(buildTree(pages.listForSpace(spaceId)), page.id).has(input.parentId)
    ) {
      throw badRequest('pages.errors.moveIntoItself');
    }

    const run = () => {
      const siblings = siblingsOf(spaceId, input.parentId).filter((row) => row.id !== page.id);
      const index = Math.min(input.position, siblings.length);
      const sameParent = input.parentId === page.parentId;
      const slug = sameParent
        ? page.slug
        : uniqueSlug(page.slug, (s) => pages.slugTaken(spaceId, input.parentId, s, page.id));
      siblings.splice(index, 0, page);
      siblings.forEach((row, position) => {
        if (row.id === page.id) pages.place(page.id, input.parentId, position, slug);
        else if (row.position !== position) pages.setPosition(row.id, position);
      });
      if (!sameParent) reindex(spaceId, page.parentId);
    };
    db.transaction(() => {
      deps.redirects.track([spaceId], run);
    })();
  };

  /**
   * Renders the draft and makes it what readers see: now (`publishAt` null)
   * or from `publishAt` on. Either way it is saved as a revision.
   */
  const release = (actor: Actor, page: Page, publishAt: number | null): void => {
    assertCan(actor, 'content.edit');
    // Drafts may have an empty title while someone is typing; readers may not.
    if (page.title.trim() === '') throw badRequest('pages.errors.titleRequired');
    const doc: DocNode = parseDocument(page.draftJson);
    const rendered = renderDocument(doc, renderOptions());
    const json = JSON.stringify(doc);
    // Not before the draft's version, so the page doesn't look "changed since publishing".
    const now = Math.max(deps.clock(), page.draftUpdatedAt);
    db.transaction(() => {
      pages.publish(
        page.id,
        {
          title: page.title,
          description: page.description,
          featureImage: page.featureImage,
          json,
          html: rendered.html,
          tocJson: JSON.stringify(rendered.toc),
          plainText: rendered.plainText,
          readingMinutes: rendered.readingMinutes,
        },
        actor.id,
        now,
        publishAt,
      );
      deps.revisions.add(
        {
          pageId: page.id,
          title: page.title,
          description: page.description,
          contentJson: json,
          userId: actor.id,
        },
        now,
      );
      deps.revisions.prune(page.id);
      deps.trackMedia?.(page.id, {
        draft: page.draftJson,
        published: json,
        draftImage: page.featureImage,
        publishedImage: page.featureImage,
      });
    })();
  };

  const service: PagesService = {
    get,

    tree: (spaceId) => buildTree(pages.listForSpace(spaceId)),

    create(actor, input) {
      assertCan(actor, 'content.edit');
      if (!deps.spaces.findById(input.spaceId)) throw notFound();
      assertParent(input.spaceId, input.parentId);
      const slug = uniqueSlug(slugify(input.title), (s) =>
        pages.slugTaken(input.spaceId, input.parentId, s),
      );
      return pages.create({ ...input, slug, userId: actor.id }, deps.clock());
    },

    updateMeta(actor, id, input) {
      assertCan(actor, 'content.edit');
      const page = get(id);
      if (pages.slugTaken(page.spaceId, page.parentId, input.slug, id)) {
        throw conflict('pages.errors.slugTaken');
      }
      db.transaction(() => {
        deps.redirects.track([page.spaceId], () => {
          pages.updateMeta(id, input, actor.id, deps.clock());
        });
      })();
    },

    saveDraft(actor, id, input) {
      assertCan(actor, 'content.edit');
      const page = get(id);
      if (input.baseVersion !== undefined && input.baseVersion !== page.draftUpdatedAt) {
        throw conflict('pages.errors.changedElsewhere');
      }
      // Versions must always move forward, even for two saves in the same millisecond.
      const version = Math.max(deps.clock(), page.draftUpdatedAt + 1);
      const json = JSON.stringify(parseDocument(input.doc));
      let featureImage = page.featureImage;
      if (input.image !== undefined) {
        featureImage = input.image === null ? null : imageFile(input.image);
        if (featureImage && deps.mediaExists && !deps.mediaExists(featureImage)) {
          throw badRequest('pages.errors.imageMissing');
        }
      }
      db.transaction(() => {
        pages.saveDraft(
          id,
          { title: input.title, description: input.description, json, featureImage },
          actor.id,
          version,
        );
        deps.trackMedia?.(id, {
          draft: json,
          published: page.publishedJson,
          draftImage: featureImage,
          publishedImage: page.publishedFeatureImage,
        });
      })();
      return version;
    },

    renderDraft(id) {
      return renderDocument(get(id).draftJson, renderOptions());
    },

    publish(actor, id) {
      release(actor, get(id), null);
    },

    schedule(actor, id, at) {
      assertCan(actor, 'content.edit');
      const page = get(id);
      const now = deps.clock();
      const state = pageState(page, now);
      // 400, not 409: the editor reads a 409 as "changed in another tab".
      if (state !== 'draft' && state !== 'scheduled') throw badRequest('pages.errors.alreadyLive');
      if (at <= now) throw badRequest('pages.errors.scheduleInPast');
      if (at > now + SCHEDULE_MAX_AHEAD) throw badRequest('pages.errors.scheduleTooFar');
      release(actor, page, at);
    },

    unpublish(actor, id) {
      assertCan(actor, 'content.edit');
      get(id);
      pages.unpublish(id, actor.id, deps.clock());
    },

    history(id) {
      get(id);
      return deps.revisions.list(id);
    },

    revision(pageId, revisionId) {
      const revision = deps.revisions.findById(revisionId);
      // Looked up through its own page only, so ids can't be mixed up between pages.
      if (revision?.pageId !== pageId) throw notFound();
      return revision;
    },

    renderRevision: (revision) => renderDocument(revision.contentJson, renderOptions()).html,

    restore(actor, pageId, revisionId) {
      assertCan(actor, 'content.edit');
      const revision = service.revision(pageId, revisionId);
      service.saveDraft(actor, pageId, {
        title: revision.title,
        description: revision.description,
        doc: parseDocument(revision.contentJson) as unknown as Record<string, unknown>,
      });
    },

    importPages(actor, target, items) {
      return db.transaction(() =>
        items.map((item) => {
          const id = service.create(actor, { ...target, title: item.title });
          service.saveDraft(actor, id, {
            title: item.title,
            description: item.description,
            doc: item.doc as unknown as Record<string, unknown>,
          });
          return id;
        }),
      )();
    },

    move,

    nudge(actor, id, direction) {
      const page = get(id);
      const siblings = siblingsOf(page.spaceId, page.parentId);
      const index = siblings.findIndex((row) => row.id === id);
      const target = ((): MoveInput | undefined => {
        switch (direction) {
          case 'up':
            return index > 0 ? { id, parentId: page.parentId, position: index - 1 } : undefined;
          case 'down':
            return index < siblings.length - 1
              ? { id, parentId: page.parentId, position: index + 1 }
              : undefined;
          case 'indent': {
            // Becomes the last child of the page just above it.
            const above = siblings[index - 1];
            if (!above) return undefined;
            return { id, parentId: above.id, position: siblingsOf(page.spaceId, above.id).length };
          }
          case 'outdent': {
            // Goes right after its parent, one level up.
            if (page.parentId === null) return undefined;
            const parent = get(page.parentId);
            const parentIndex = siblingsOf(page.spaceId, parent.parentId).findIndex(
              (r) => r.id === parent.id,
            );
            return { id, parentId: parent.parentId, position: parentIndex + 1 };
          }
        }
      })();
      // At the edge already (e.g. "up" on the first page): nothing to do.
      if (target) move(actor, target);
      else assertCan(actor, 'content.edit');
    },

    delete(actor, id) {
      assertCan(actor, 'content.edit');
      const page = get(id);
      db.transaction(() => {
        // Children go too (ON DELETE CASCADE); the admin confirms this first.
        pages.delete(id);
        reindex(page.spaceId, page.parentId);
      })();
    },
  };
  return service;
}
