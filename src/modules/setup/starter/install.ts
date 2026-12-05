/**
 * Creates the example spaces and pages chosen in setup, through the same
 * services the admin uses, so the content gets real slugs, positions,
 * rendered HTML and revisions.
 */
import type { Actor } from '../../../shared/types.js';
import type { PagesService } from '../../pages/pages.service.js';
import type { SpacesService } from '../../spaces/spaces.service.js';
import type { StarterChoice } from '../setup.schemas.js';
import type { StarterContentInstaller } from '../starter-content.js';
import { docsStarter } from './docs.js';
import type { StarterPage, StarterSpace } from './nodes.js';
import { tutorialsStarter } from './tutorials.js';

const STARTERS: Record<StarterChoice, StarterSpace[]> = {
  empty: [],
  docs: docsStarter,
  tutorials: tutorialsStarter,
};

export function createStarterContentInstaller(deps: {
  spaces: SpacesService;
  pages: PagesService;
}): StarterContentInstaller {
  const addPages = (
    actor: Actor,
    spaceId: number,
    parentId: number | null,
    list: StarterPage[],
  ): void => {
    for (const page of list) {
      const id = deps.pages.create(actor, { spaceId, parentId, title: page.title });
      const { slug } = deps.pages.get(id);
      deps.pages.updateMeta(actor, id, { title: page.title, slug, description: page.description });
      deps.pages.saveDraft(actor, id, { type: 'doc', content: page.content });
      if (!page.draft) deps.pages.publish(actor, id);
      addPages(actor, spaceId, id, page.children ?? []);
    }
  };

  return (choice, ownerId) => {
    const actor: Actor = { id: ownerId, role: 'owner' };
    for (const space of STARTERS[choice]) {
      const created = deps.spaces.create(actor, {
        title: space.title,
        slug: space.slug,
        description: space.description,
        icon: space.icon,
        visibility: space.visibility ?? 'public',
      });
      addPages(actor, created.id, null, space.pages);
    }
  };
}
