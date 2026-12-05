/**
 * Renders page content (Tiptap JSON) to HTML, once, when a page is published.
 * Readers are served the stored result, so rendering cost never affects them.
 *
 * Security rules, all enforced here:
 *  - only node types in the block allow-list and marks in the mark list render
 *  - all text and attribute values are escaped
 *  - link and image URLs pass the allow-list in urls.ts
 *  - user-supplied HTML is never output, whatever the JSON contains
 *
 * Unknown node types are dropped together with their content: rendering
 * their children could put text in places the page layout doesn't expect.
 */
import { escapeHtml } from '../shared/html.js';
import { slugify } from '../shared/slug.js';
import { blockSpec } from './blocks/index.js';
import { markOrder, markSpec } from './marks.js';
import { parseDocument } from './schema.js';
import type { DocNode, Highlighter, RenderContext, RenderLabels, TocEntry } from './types.js';

export interface RenderOptions {
  labels: RenderLabels;
  highlight?: Highlighter | undefined;
}

export interface RenderResult {
  html: string;
  toc: TocEntry[];
  plainText: string;
  readingMinutes: number;
}

const WORDS_PER_MINUTE = 220;
/** Ids the page layout itself uses; headings with these names get a suffix. */
const RESERVED_IDS = new Set(['main', 'content', 'toc', 'sidebar', 'search', 'top']);

function renderText(node: DocNode): string {
  let html = escapeHtml(node.text ?? '');
  const seen = new Set<string>();
  const marks = (node.marks ?? [])
    .filter((mark) => !seen.has(mark.type) && seen.add(mark.type))
    .sort((a, b) => markOrder(b.type) - markOrder(a.type));
  for (const mark of marks) {
    const tags = markSpec(mark.type)?.wrap(mark);
    if (tags) html = `${tags[0]}${html}${tags[1]}`;
  }
  return html;
}

/** Text of a node and its descendants, ignoring node types that don't render. */
export function nodeText(node: DocNode): string {
  if (node.type === 'text') return node.text ?? '';
  if (node.type !== 'doc' && !blockSpec(node.type)) return '';
  if (node.type === 'hardBreak') return '\n';
  // Block children (paragraphs, list items…) each start on a new line.
  const separator = node.content?.some((c) => blockSpec(c.type)?.block) ? '\n' : '';
  return (node.content ?? []).map(nodeText).join(separator);
}

export function plainTextOf(doc: DocNode): string {
  return nodeText(doc)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function readingMinutes(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / WORDS_PER_MINUTE));
}

export function renderDocument(input: unknown, options: RenderOptions): RenderResult {
  const doc = parseDocument(input);
  const toc: TocEntry[] = [];
  const usedIds = new Map<string, number>();

  const ctx: RenderContext = {
    labels: options.labels,
    highlight: options.highlight,
    children: (node) => (node.content ?? []).map(renderNode).join(''),
    text: nodeText,
    addHeading(text, level) {
      const base = slugify(text, 'section');
      const n = (usedIds.get(base) ?? (RESERVED_IDS.has(base) ? 1 : 0)) + 1;
      usedIds.set(base, n);
      const id = n === 1 ? base : `${base}-${n}`;
      toc.push({ id, text: text.trim(), level });
      return id;
    },
  };

  function renderNode(node: DocNode): string {
    if (node.type === 'text') return renderText(node);
    const spec = blockSpec(node.type);
    return spec ? spec.render(node, ctx) : '';
  }

  const html = ctx.children(doc);
  const plainText = plainTextOf(doc);
  return { html, toc, plainText, readingMinutes: readingMinutes(plainText) };
}
