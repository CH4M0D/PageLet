import { describe, expect, it } from 'vitest';
import {
  MATCH_END,
  MATCH_START,
  toMatchQuery,
} from '../../src/modules/search/search.repository.js';
import { snippetToHtml } from '../../src/modules/search/search.service.js';
import { parseTags, TAGS_PER_PAGE } from '../../src/modules/tags/tags.service.js';

describe('toMatchQuery', () => {
  it('quotes every word and lets the last one be unfinished', () => {
    expect(toMatchQuery('linux perm')).toBe('"linux" "perm"*');
  });

  it('drops operators and punctuation', () => {
    expect(toMatchQuery('"a" OR -b NEAR(c)')).toBe('"a" "OR" "b" "NEAR" "c"*');
    expect(toMatchQuery('  ()*^ ')).toBeUndefined();
  });

  it('keeps letters from any script', () => {
    expect(toMatchQuery('සිංහල café')).toBe('"සිංහල" "café"*');
  });

  it('uses at most eight words', () => {
    expect(toMatchQuery('a b c d e f g h i j')?.split(' ')).toHaveLength(8);
  });
});

describe('snippetToHtml', () => {
  it('escapes text and marks matches', () => {
    expect(snippetToHtml(`<b>${MATCH_START}chmod${MATCH_END}</b> & more`)).toBe(
      '&lt;b&gt;<mark>chmod</mark>&lt;/b&gt; &amp; more',
    );
  });
});

describe('parseTags', () => {
  it('splits on commas, trims and drops duplicates by address', () => {
    expect(parseTags(' Linux ,web   basics,, linux,Web Basics')).toEqual([
      { name: 'Linux', slug: 'linux' },
      { name: 'web basics', slug: 'web-basics' },
    ]);
  });

  it('keeps at most the allowed number', () => {
    const many = Array.from({ length: 15 }, (_, i) => `tag${String(i)}`).join(',');
    expect(parseTags(many)).toHaveLength(TAGS_PER_PAGE);
  });
});
