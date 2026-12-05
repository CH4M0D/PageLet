import { describe, expect, it } from 'vitest';
import { REVISIONS_KEPT } from '../../src/modules/revisions/revisions.repository.js';
import { AppError } from '../../src/shared/errors.js';
import { createContent } from '../helpers/content.js';

const titles = (nodes: { title: string }[]) => nodes.map((n) => n.title);

describe('spaces', () => {
  it('makes a slug from the title and avoids taken and reserved ones', async () => {
    const c = await createContent();
    expect(c.space('Guides').slug).toBe('guides');
    expect(c.space('Guides').slug).toBe('guides-2');
    expect(c.space('Admin').slug).toBe('admin-2');
  });

  it('rejects a typed slug that is reserved or taken', async () => {
    const c = await createContent();
    c.space('Guides');
    expect(() => c.space('Other', { slug: 'guides' })).toThrow(AppError);
    expect(() => c.space('Other', { slug: 'search' })).toThrow(AppError);
  });

  it('lets editors create spaces but not delete them', async () => {
    const c = await createContent();
    const space = c.spaces.create(c.editor, {
      title: 'Notes',
      slug: '',
      description: '',
      icon: '',
      visibility: 'public',
    });
    expect(() => {
      c.spaces.delete(c.editor, space.id);
    }).toThrow(expect.objectContaining({ code: 'FORBIDDEN' }));
    c.spaces.delete(c.owner, space.id);
    expect(c.spaces.list()).toHaveLength(0);
  });

  it('reorders only with the complete list of spaces', async () => {
    const c = await createContent();
    const a = c.space('A');
    const b = c.space('B');
    c.spaces.reorder(c.owner, [b.id, a.id]);
    expect(titles(c.spaces.list())).toEqual(['B', 'A']);
    expect(() => {
      c.spaces.reorder(c.owner, [a.id]);
    }).toThrow(AppError);
  });

  it('deleting a space deletes its pages', async () => {
    const c = await createContent();
    const space = c.space('Guides');
    c.page(space.id, 'One');
    c.spaces.delete(c.owner, space.id);
    expect(c.db.prepare('SELECT COUNT(*) AS n FROM pages').get()).toEqual({ n: 0 });
  });
});

describe('pages: slugs and the tree', () => {
  it('gives duplicate titles unique slugs among siblings only', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    const parent = c.page(id, 'Setup');
    const a = c.page(id, 'Install');
    const b = c.page(id, 'Install');
    const child = c.page(id, 'Install', { parentId: parent });
    expect([a, b, child].map((p) => c.pages.get(p).slug)).toEqual([
      'install',
      'install-2',
      'install',
    ]);
  });

  it('rejects a parent from another space', async () => {
    const c = await createContent();
    const one = c.space('One');
    const two = c.space('Two');
    const parent = c.page(one.id, 'Parent');
    expect(() =>
      c.pages.create(c.owner, { spaceId: two.id, parentId: parent, title: 'X' }),
    ).toThrow(expect.objectContaining({ messageKey: 'pages.errors.badParent' }));
  });

  it('rejects a hand-typed slug that a sibling already uses', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    c.page(id, 'Install');
    const other = c.page(id, 'Other');
    expect(() => {
      c.pages.updateMeta(c.owner, other, { title: 'Other', slug: 'install', description: '' });
    }).toThrow(expect.objectContaining({ code: 'CONFLICT' }));
  });

  it('moves pages and keeps positions 0, 1, 2…', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    const a = c.page(id, 'A');
    const b = c.page(id, 'B');
    const d = c.page(id, 'C');
    c.pages.move(c.owner, { id: d, parentId: null, position: 0 });
    expect(titles(c.pages.tree(id))).toEqual(['C', 'A', 'B']);

    c.pages.move(c.owner, { id: a, parentId: b, position: 0 });
    const tree = c.pages.tree(id);
    expect(titles(tree)).toEqual(['C', 'B']);
    expect(tree.map((n) => n.position)).toEqual([0, 1]);
    expect(titles(tree.at(1)?.children ?? [])).toEqual(['A']);
  });

  it('never moves a page inside itself or its own children', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    const parent = c.page(id, 'Parent');
    const child = c.page(id, 'Child', { parentId: parent });
    for (const target of [parent, child]) {
      expect(() => {
        c.pages.move(c.owner, { id: parent, parentId: target, position: 0 });
      }).toThrow(expect.objectContaining({ messageKey: 'pages.errors.moveIntoItself' }));
    }
  });

  it('renames a moved page whose slug is taken at its new level', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    const parent = c.page(id, 'Parent');
    c.page(id, 'Intro', { parentId: parent });
    const intro = c.page(id, 'Intro');
    c.pages.move(c.owner, { id: intro, parentId: parent, position: 5 });
    expect(c.pages.get(intro).slug).toBe('intro-2');
  });

  it('nudges up, down, into the page above and back out', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    const a = c.page(id, 'A');
    const b = c.page(id, 'B');
    c.pages.nudge(c.owner, b, 'up');
    expect(titles(c.pages.tree(id))).toEqual(['B', 'A']);
    c.pages.nudge(c.owner, a, 'indent');
    expect(c.pages.get(a).parentId).toBe(b);
    c.pages.nudge(c.owner, a, 'outdent');
    expect(titles(c.pages.tree(id))).toEqual(['B', 'A']);
    // Already at the edge: no change, no error.
    c.pages.nudge(c.owner, b, 'up');
    expect(titles(c.pages.tree(id))).toEqual(['B', 'A']);
  });

  it('deletes a page with its children and closes the gap', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    c.page(id, 'A');
    const b = c.page(id, 'B');
    c.page(id, 'C');
    const child = c.page(id, 'Child', { parentId: b });
    c.pages.delete(c.owner, b);
    const tree = c.pages.tree(id);
    expect(titles(tree)).toEqual(['A', 'C']);
    expect(tree.map((n) => n.position)).toEqual([0, 1]);
    expect(() => c.pages.get(child)).toThrow(expect.objectContaining({ code: 'NOT_FOUND' }));
  });
});

describe('pages: publishing', () => {
  it('renders the draft and saves a revision', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    const page = c.page(id, 'Hello', { text: 'First words' });
    const stored = c.pages.get(page);
    expect(stored.status).toBe('published');
    expect(stored.publishedHtml).toBe('<p>First words</p>');
    expect(c.revisions.count(page)).toBe(1);
  });

  it('keeps only the newest revisions', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    const page = c.page(id, 'Busy');
    for (let n = 0; n < REVISIONS_KEPT + 5; n++) {
      c.clock.advance(1000);
      c.pages.publish(c.owner, page);
    }
    expect(c.revisions.count(page)).toBe(REVISIONS_KEPT);
  });

  it('changes readers see only after publishing', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    const page = c.page(id, 'Old title');
    c.clock.advance(1000);
    c.pages.updateMeta(c.owner, page, { title: 'New title', slug: 'old-title', description: '' });
    expect(c.pages.get(page).publishedTitle).toBe('Old title');
    c.pages.publish(c.owner, page);
    expect(c.pages.get(page).publishedTitle).toBe('New title');
  });
});

describe('redirects', () => {
  it('remembers the old address when a published page is renamed', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    const page = c.page(id, 'Install');
    c.pages.updateMeta(c.owner, page, { title: 'Install', slug: 'installation', description: '' });
    expect(c.redirects.resolve('/guides/install')).toBe(page);
  });

  it('covers child pages when a parent or space is renamed', async () => {
    const c = await createContent();
    const space = c.space('Guides');
    const parent = c.page(space.id, 'Linux');
    const child = c.page(space.id, 'Permissions', { parentId: parent });
    c.pages.updateMeta(c.owner, parent, { title: 'Linux', slug: 'gnu-linux', description: '' });
    expect(c.redirects.resolve('/guides/linux/permissions')).toBe(child);

    c.spaces.update(c.owner, space.id, {
      title: 'Docs',
      slug: 'docs',
      description: '',
      icon: '',
      visibility: 'public',
    });
    expect(c.redirects.resolve('/guides/gnu-linux/permissions')).toBe(child);
  });

  it('adds none for drafts, which were never public', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    const draft = c.page(id, 'Secret plan', { publish: false });
    c.pages.updateMeta(c.owner, draft, { title: 'Plan', slug: 'plan', description: '' });
    expect(c.redirects.resolve('/guides/secret-plan')).toBeUndefined();
  });
});
