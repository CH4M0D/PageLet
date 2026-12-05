/**
 * Inline formatting allowed in text: bold, italic, strikethrough, inline
 * code, highlight and links. Any other mark is ignored (the text stays).
 */
import { escapeHtml } from '../shared/html.js';
import { attrString, type MarkSpec } from './types.js';
import { isExternal, safeUrl } from './urls.js';

const simple = (type: string, tag: string): MarkSpec => ({
  type,
  wrap: () => [`<${tag}>`, `</${tag}>`],
});

const link: MarkSpec = {
  type: 'link',
  wrap(mark) {
    const href = safeUrl(attrString(mark, 'href'), 'link');
    // An unsafe link keeps its text but loses the link.
    if (!href) return undefined;
    const rel = isExternal(href) ? ' rel="noopener noreferrer"' : '';
    return [`<a href="${escapeHtml(href)}"${rel}>`, '</a>'];
  },
};

export const MARKS: readonly MarkSpec[] = [
  simple('bold', 'strong'),
  simple('italic', 'em'),
  simple('strike', 's'),
  simple('code', 'code'),
  simple('highlight', 'mark'),
  link,
];

const byType = new Map(MARKS.map((spec) => [spec.type, spec]));

/** Order in which marks nest, so output is stable whatever order the JSON uses. */
const ORDER = MARKS.map((spec) => spec.type);

export function markSpec(type: string): MarkSpec | undefined {
  return byType.get(type);
}

export function markOrder(type: string): number {
  const index = ORDER.indexOf(type);
  return index === -1 ? ORDER.length : index;
}
