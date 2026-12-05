import { describe, expect, it } from 'vitest';
import { HOUR } from '../../src/shared/time.js';
import { createContent } from '../helpers/content.js';

const anonymous = { signedIn: false };
const member = { signedIn: true };

describe('what readers can see', () => {
  it('shows published pages and hides drafts', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    c.page(id, 'Public');
    c.page(id, 'Draft', { publish: false });
    expect(c.publicSite.page(anonymous, 'guides', ['public'])).toBeDefined();
    expect(c.publicSite.page(anonymous, 'guides', ['draft'])).toBeUndefined();
    expect(c.publicSite.space(anonymous, 'guides')?.tree.map((n) => n.title)).toEqual(['Public']);
  });

  it('hides an unpublished page again', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    const page = c.page(id, 'Gone');
    c.pages.unpublish(c.owner, page);
    expect(c.publicSite.page(anonymous, 'guides', ['gone'])).toBeUndefined();
    expect(c.publicSite.latest(anonymous, 10)).toEqual([]);
  });

  it('hides scheduled pages until their time comes', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    const page = c.page(id, 'Soon');
    c.db.prepare('UPDATE pages SET publish_at = ? WHERE id = ?').run(c.clock() + HOUR, page);
    expect(c.publicSite.page(anonymous, 'guides', ['soon'])).toBeUndefined();
    expect(c.publicSite.latest(anonymous, 10)).toEqual([]);
    c.clock.advance(HOUR);
    expect(c.publicSite.page(anonymous, 'guides', ['soon'])).toBeDefined();
  });

  it('hides published pages under a draft parent', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    const parent = c.page(id, 'Parent', { publish: false });
    c.page(id, 'Child', { parentId: parent });
    expect(c.publicSite.page(anonymous, 'guides', ['parent', 'child'])).toBeUndefined();
    expect(c.publicSite.space(anonymous, 'guides')?.tree).toEqual([]);
    expect(c.publicSite.latest(anonymous, 10)).toEqual([]);
  });

  it('shows private spaces only to signed-in readers', async () => {
    const c = await createContent();
    const { id } = c.space('Team', { visibility: 'private' });
    c.page(id, 'Notes');
    expect(c.publicSite.spaces(anonymous)).toEqual([]);
    expect(c.publicSite.space(anonymous, 'team')).toBeUndefined();
    expect(c.publicSite.page(anonymous, 'team', ['notes'])).toBeUndefined();
    expect(c.publicSite.latest(anonymous, 10)).toEqual([]);
    expect(c.publicSite.page(member, 'team', ['notes'])).toBeDefined();
  });

  it('only redirects to pages the reader may see', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    const page = c.page(id, 'Old');
    c.pages.updateMeta(c.owner, page, { title: 'Old', slug: 'new', description: '' });
    expect(c.publicSite.redirect(anonymous, '/guides/old')).toBe('/guides/new');
    c.pages.unpublish(c.owner, page);
    expect(c.publicSite.redirect(anonymous, '/guides/old')).toBeUndefined();
  });

  it('works out breadcrumbs and previous/next in reading order', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    const linux = c.page(id, 'Linux');
    c.page(id, 'Files', { parentId: linux });
    c.page(id, 'Processes', { parentId: linux });
    const view = c.publicSite.page(anonymous, 'guides', ['linux', 'files']);
    expect(view?.breadcrumbs.map((n) => n.title)).toEqual(['Linux']);
    expect(view?.previous?.title).toBe('Linux');
    expect(view?.next?.title).toBe('Processes');
  });
});
