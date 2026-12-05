import { describe, expect, it } from 'vitest';
import { isValidSlug, SLUG_MAX, slugify, uniqueSlug } from '../../src/shared/slug.js';
import {
  buildTree,
  findByPath,
  flattenTree,
  subtreeIds,
  type TreeRow,
} from '../../src/shared/tree.js';

describe('slugify', () => {
  it.each([
    ['Getting Started', 'getting-started'],
    ['  Café & Crème Brûlée!  ', 'cafe-and-creme-brulee'],
    ['C++ / C# basics', 'c-c-basics'],
    ['HTB: "Lame" walkthrough', 'htb-lame-walkthrough'],
    ['日本語', 'page'],
    ['---', 'page'],
  ])('%j → %j', (input, expected) => {
    expect(slugify(input)).toBe(expected);
  });

  it('limits length without a trailing hyphen', () => {
    const slug = slugify('word '.repeat(40));
    expect(slug.length).toBeLessThanOrEqual(SLUG_MAX);
    expect(slug.endsWith('-')).toBe(false);
    expect(isValidSlug(slug)).toBe(true);
  });

  it('validates slugs', () => {
    expect(isValidSlug('a-b-1')).toBe(true);
    for (const bad of ['', 'A', 'a--b', '-a', 'a-', 'a b', 'a/b', '..'])
      expect(isValidSlug(bad)).toBe(false);
  });

  it('finds the next free slug', () => {
    const taken = new Set(['intro', 'intro-2']);
    expect(uniqueSlug('intro', (s) => taken.has(s))).toBe('intro-3');
    expect(uniqueSlug('new', (s) => taken.has(s))).toBe('new');
    const long = 'x'.repeat(SLUG_MAX);
    expect(uniqueSlug(long, (s) => s === long)).toHaveLength(SLUG_MAX);
  });
});

describe('page trees', () => {
  const rows: TreeRow[] = [
    { id: 1, parentId: null, position: 1, slug: 'linux' },
    { id: 2, parentId: null, position: 0, slug: 'intro' },
    { id: 3, parentId: 1, position: 0, slug: 'permissions' },
    { id: 4, parentId: 3, position: 0, slug: 'umask' },
    { id: 5, parentId: 99, position: 0, slug: 'orphan' },
  ];
  const tree = buildTree(rows);

  it('nests and orders pages, computing their paths', () => {
    expect(tree.map((n) => n.slug)).toEqual(['intro', 'linux']);
    expect(findByPath(tree, ['linux', 'permissions', 'umask'])?.path).toEqual([
      'linux',
      'permissions',
      'umask',
    ]);
  });

  it('drops pages whose parent is missing (e.g. a hidden draft parent)', () => {
    expect(flattenTree(tree).map((n) => n.id)).toEqual([2, 1, 3, 4]);
  });

  it('finds subtrees and unknown paths', () => {
    expect([...subtreeIds(tree, 1)]).toEqual([1, 3, 4]);
    expect(findByPath(tree, ['linux', 'nope'])).toBeUndefined();
  });

  it('survives a cycle in corrupted data', () => {
    const cyclic = buildTree([
      { id: 1, parentId: null, position: 0, slug: 'a' },
      { id: 2, parentId: 1, position: 0, slug: 'b' },
      { id: 1, parentId: 2, position: 0, slug: 'a-again' },
    ]);
    expect(flattenTree(cyclic).length).toBeLessThan(10);
  });
});
