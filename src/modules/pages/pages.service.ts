/**
 * Pages: create, edit details, move within the tree, publish and delete.
 *
 * Rules kept here (not in routes):
 *  - slugs are unique among siblings; new and moved pages get "-2", "-3"…
 *    instead of failing, while a slug typed by hand must be free
 *  - a page can't move under itself or into another space
 *  - sibling positions stay 0, 1, 2… after every change
 *  - URL changes to published pages leave redirects behind (see redirects.service)
 *  - publishing renders the draft once and saves a revision
 */
import { renderDocument } from '../../content/render.js';
import { parseDocument } from '../../content/schema.js';
import type { DocNode, Highlighter, RenderLabels } from '../../content/types.js';
import type { Db } from '../../db/connection.js';
import { badRequest, conflict, notFound } from '../../shared/errors.js';
import { slugify, uniqueSlug } from '../../shared/slug.js';
import type { Clock } from '../../shared/time.js';
import { buildTree, subtreeIds, type TreeNode } from '../../shared/tree.js';
import type { Actor } from '../../shared/types.js';
import { assertCan } from '../auth/permissions.js';
import type { RedirectsService } from '../redirects/redirects.service.js';
import type { RevisionsRepository } from '../revisions/revisions.repository.js';
import type { SpacesRepository } from '../spaces/spaces.repository.js';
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
  unpublish(actor: Actor, id: number): void;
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
  trackMedia?: (pageId: number, docs: { draft: string | null; published: string | null }) => void;
  clock: Clock;
}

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
      db.transaction(() => {
        pages.saveDraft(
          id,
          { title: input.title, description: input.description, json },
          actor.id,
          version,
        );
        deps.trackMedia?.(id, { draft: json, published: page.publishedJson });
      })();
      return version;
    },

    renderDraft(id) {
      return renderDocument(get(id).draftJson, renderOptions());
    },

    publish(actor, id) {
      assertCan(actor, 'content.edit');
      const page = get(id);
      // Drafts may have an empty title while someone is typing; readers may not.
      if (page.title.trim() === '') throw badRequest('pages.errors.titleRequired');
      const doc: DocNode = parseDocument(page.draftJson);
      const rendered = renderDocument(doc, renderOptions());
      const json = JSON.stringify(doc);
      // Not before the draft's version, so the page doesn't look "changed since publishing".
      const now = Math.max(deps.clock(), page.draftUpdatedAt);
      db.transaction(() => {
        pages.publish(
          id,
          {
            title: page.title,
            description: page.description,
            json,
            html: rendered.html,
            tocJson: JSON.stringify(rendered.toc),
            plainText: rendered.plainText,
            readingMinutes: rendered.readingMinutes,
          },
          actor.id,
          now,
        );
        deps.revisions.add(
          {
            pageId: id,
            title: page.title,
            description: page.description,
            contentJson: json,
            userId: actor.id,
          },
          now,
        );
        deps.revisions.prune(id);
        deps.trackMedia?.(id, { draft: page.draftJson, published: json });
      })();
    },

    unpublish(actor, id) {
      assertCan(actor, 'content.edit');
      get(id);
      pages.unpublish(id, actor.id, deps.clock());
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
