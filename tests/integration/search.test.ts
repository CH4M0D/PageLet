/**
 * Search and tags only ever show readers what they may see: published,
 * not scheduled for later, not under a hidden parent, not in a private
 * space unless signed in.
 */
import { describe, expect, it } from 'vitest';
import { HOUR } from '../../src/shared/time.js';
import { createContent } from '../helpers/content.js';

const anonymous = { signedIn: false };
const member = { signedIn: true };

const titles = (results: { title: string }[]) => results.map((r) => r.title);

describe('search', () => {
  it('finds published pages by title and text, with the match marked', async () => {
    const c = await createContent();
    const { id } = c.space('Tutorials');
    c.page(id, 'Linux permissions', { text: 'Use chmod to change who can read a file.' });
    c.page(id, 'Networking', { text: 'Ports and sockets.' });

    expect(titles(c.search.search(anonymous, 'permissions'))).toEqual(['Linux permissions']);
    const [hit] = c.search.search(anonymous, 'chmod');
    expect(hit?.href).toBe('/tutorials/linux-permissions');
    expect(hit?.spaceTitle).toBe('Tutorials');
    expect(hit?.snippetHtml).toContain('<mark>chmod</mark>');
  });

  it('matches the start of the last word while typing', async () => {
    const c = await createContent();
    const { id } = c.space('Tutorials');
    c.page(id, 'Linux permissions');
    expect(titles(c.search.search(anonymous, 'linux perm'))).toEqual(['Linux permissions']);
    expect(c.search.search(anonymous, 'perm linux')).toEqual([]);
  });

  it('ranks title matches above text matches', async () => {
    const c = await createContent();
    const { id } = c.space('Tutorials');
    c.page(id, 'Shells', { text: 'Bash is one shell among many.' });
    c.page(id, 'Bash basics', { text: 'Getting started.' });
    expect(titles(c.search.search(anonymous, 'bash'))).toEqual(['Bash basics', 'Shells']);
  });

  it('never fails on odd input', async () => {
    const c = await createContent();
    const { id } = c.space('Tutorials');
    c.page(id, 'Quotes');
    for (const input of ['"', 'NEAR(', '*', 'a OR', '-x', '   ', '()^:']) {
      expect(() => c.search.search(anonymous, input)).not.toThrow();
    }
    expect(c.search.search(anonymous, '')).toEqual([]);
  });

  it('escapes page text in snippets', async () => {
    const c = await createContent();
    const { id } = c.space('Tutorials');
    c.page(id, 'Html', { text: 'Write <script>alert(1)</script> carefully' });
    const [hit] = c.search.search(anonymous, 'carefully');
    expect(hit?.snippetHtml).not.toContain('<script>');
    expect(hit?.snippetHtml).toContain('&lt;script&gt;');
  });

  it('leaves out drafts, unpublished and scheduled pages', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    c.page(id, 'Draft secret', { publish: false });
    const gone = c.page(id, 'Gone secret');
    c.pages.unpublish(c.owner, gone);
    const soon = c.page(id, 'Soon secret');
    c.db.prepare('UPDATE pages SET publish_at = ? WHERE id = ?').run(c.clock() + HOUR, soon);

    expect(c.search.search(member, 'secret')).toEqual([]);
    c.clock.advance(HOUR);
    expect(titles(c.search.search(member, 'secret'))).toEqual(['Soon secret']);
  });

  it('searches the published version, not unpublished edits', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    const page = c.page(id, 'Setup', { text: 'Install the package.' });
    c.pages.saveDraft(c.owner, page, {
      title: 'Setup',
      description: '',
      doc: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'zebra' }] }],
      },
    });
    expect(c.search.search(anonymous, 'zebra')).toEqual([]);
    expect(titles(c.search.search(anonymous, 'install'))).toEqual(['Setup']);
  });

  it('leaves out pages under a hidden parent', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    const parent = c.page(id, 'Parent', { publish: false });
    c.page(id, 'Orphan secret', { parentId: parent });
    expect(c.search.search(anonymous, 'secret')).toEqual([]);
  });

  it('shows private spaces only to signed-in readers', async () => {
    const c = await createContent();
    const { id } = c.space('Team', { visibility: 'private' });
    c.page(id, 'Team secret');
    expect(c.search.search(anonymous, 'secret')).toEqual([]);
    expect(titles(c.search.search(member, 'secret'))).toEqual(['Team secret']);
  });
});

describe('tags', () => {
  it('saves, lists and replaces the tags on a page', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    const page = c.page(id, 'Permissions');
    c.tags.setForPage(c.editor, page, 'Linux, security, linux');
    expect(c.tags.forPage(page).map((t) => t.name)).toEqual(['Linux', 'security']);

    c.tags.setForPage(c.editor, page, 'security');
    expect(c.tags.forPage(page).map((t) => t.slug)).toEqual(['security']);
    // A tag no page uses any more is gone.
    expect(c.tags.publicTag(member, 'linux')).toBeUndefined();
  });

  it('lists only pages the reader may see under a tag', async () => {
    const c = await createContent();
    const guides = c.space('Guides');
    const team = c.space('Team', { visibility: 'private' });
    c.tags.setForPage(c.owner, c.page(guides.id, 'Public page'), 'linux');
    c.tags.setForPage(c.owner, c.page(guides.id, 'Draft page', { publish: false }), 'linux');
    c.tags.setForPage(c.owner, c.page(team.id, 'Team page'), 'linux');

    expect(titles(c.tags.publicTag(anonymous, 'linux')?.pages ?? [])).toEqual(['Public page']);
    expect(titles(c.tags.publicTag(member, 'linux')?.pages ?? [])).toEqual([
      'Public page',
      'Team page',
    ]);
  });

  it('hides a tag used only on pages the reader cannot see', async () => {
    const c = await createContent();
    const { id } = c.space('Guides');
    c.tags.setForPage(c.owner, c.page(id, 'Draft', { publish: false }), 'secret');
    expect(c.tags.publicTag(member, 'secret')).toBeUndefined();
  });
});
