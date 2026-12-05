/**
 * Spaces: create, edit, reorder and delete. Permission checks live here, so
 * they hold for every route that calls the service.
 */
import { badRequest, conflict, notFound } from '../../shared/errors.js';
import { slugify, uniqueSlug } from '../../shared/slug.js';
import type { Clock } from '../../shared/time.js';
import type { Actor } from '../../shared/types.js';
import { assertCan } from '../auth/permissions.js';
import type { RedirectsService } from '../redirects/redirects.service.js';
import { RESERVED_SPACE_SLUGS, type SpaceInput } from './spaces.schemas.js';
import type { Space, SpacesRepository } from './spaces.repository.js';

export interface SpacesService {
  list(): Space[];
  get(id: number): Space;
  findBySlug(slug: string): Space | undefined;
  pageCounts(): Map<number, number>;
  create(actor: Actor, input: SpaceInput): Space;
  update(actor: Actor, id: number, input: SpaceInput): Space;
  reorder(actor: Actor, orderedIds: readonly number[]): void;
  delete(actor: Actor, id: number): void;
}

export function createSpacesService(deps: {
  repository: SpacesRepository;
  redirects: RedirectsService;
  clock: Clock;
}): SpacesService {
  const { repository } = deps;

  const get = (id: number): Space => {
    const space = repository.findById(id);
    if (!space) throw notFound();
    return space;
  };

  const isTaken = (slug: string, exceptId = 0): boolean => {
    if (RESERVED_SPACE_SLUGS.has(slug)) return true;
    const existing = repository.findBySlug(slug);
    return existing !== undefined && existing.id !== exceptId;
  };

  /** A typed slug must be free; an empty one is made from the title. */
  const chooseSlug = (input: SpaceInput, exceptId?: number): string => {
    if (input.slug === '')
      return uniqueSlug(slugify(input.title, 'space'), (s) => isTaken(s, exceptId));
    if (RESERVED_SPACE_SLUGS.has(input.slug)) throw badRequest('spaces.errors.slugReserved');
    if (isTaken(input.slug, exceptId)) throw conflict('spaces.errors.slugTaken');
    return input.slug;
  };

  const fields = (input: SpaceInput, slug: string) => ({
    title: input.title,
    slug,
    description: input.description,
    icon: input.icon === '' ? null : input.icon,
    visibility: input.visibility,
  });

  return {
    list: () => repository.list(),
    get,
    findBySlug: (slug) => repository.findBySlug(slug),
    pageCounts: () => repository.pageCounts(),

    create(actor, input) {
      assertCan(actor, 'content.edit');
      return repository.create(fields(input, chooseSlug(input)), deps.clock());
    },

    update(actor, id, input) {
      assertCan(actor, 'content.edit');
      get(id);
      const slug = chooseSlug(input, id);
      deps.redirects.track([id], () => {
        repository.update(id, fields(input, slug), deps.clock());
      });
      return get(id);
    },

    reorder(actor, orderedIds) {
      assertCan(actor, 'content.edit');
      const current = repository.list().map((space) => space.id);
      const same =
        orderedIds.length === current.length &&
        new Set(orderedIds).size === current.length &&
        orderedIds.every((id) => current.includes(id));
      // A partial list would leave positions ambiguous; the client resends the whole order.
      if (!same) throw conflict('errors.conflict.message');
      repository.setPositions(orderedIds);
    },

    delete(actor, id) {
      assertCan(actor, 'spaces.delete');
      get(id);
      repository.delete(id);
    },
  };
}
