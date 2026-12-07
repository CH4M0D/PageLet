/**
 * Page content → Markdown, for "Export Markdown".
 *
 * Each block writes itself (BlockSpec.markdown in blocks/); this file joins
 * blocks and writes inline text with its marks. The output is ordinary
 * GitHub-flavoured Markdown: callouts become GitHub alerts and expandable
 * sections become <details>, so the file reads well on GitHub too, and
 * importing it again gives back the same blocks (see markdown-import.ts).
 */
import { blockSpec } from './blocks/index.js';
import { escapeLineStart, escapeText, fenceFor, markdownUrl } from './markdown-syntax.js';
import { markOrder } from './marks.js';
import { parseDocument } from './schema.js';
import type { DocNode, Mark, MarkdownContext } from './types.js';
import { safeUrl } from './urls.js';

/** Marks written around text; "code" is handled separately (its text isn't escaped). */
const WRAPPERS: Record<string, [string, string] | undefined> = {
  bold: ['**', '**'],
  italic: ['_', '_'],
  strike: ['~~', '~~'],
  highlight: ['==', '=='],
};

const sameMark = (a: Mark, b: Mark): boolean =>
  a.type === b.type && (a.type !== 'link' || a.attrs?.href === b.attrs?.href);

/** The marks we can write, outermost first, in a stable order. */
function writableMarks(node: DocNode): Mark[] {
  return (node.marks ?? [])
    .filter((mark) => {
      if (mark.type === 'link') {
        const href = mark.attrs?.href;
        return typeof href === 'string' && safeUrl(href, 'link') !== undefined;
      }
      return WRAPPERS[mark.type] !== undefined;
    })
    .sort((a, b) => markOrder(b.type) - markOrder(a.type));
}

function openMark(mark: Mark): string {
  return mark.type === 'link' ? '[' : (WRAPPERS[mark.type]?.[0] ?? '');
}

function closeMark(mark: Mark): string {
  if (mark.type === 'link') {
    const href = typeof mark.attrs?.href === 'string' ? mark.attrs.href : '';
    return `](${markdownUrl(href)})`;
  }
  return WRAPPERS[mark.type]?.[1] ?? '';
}

function codeSpan(text: string): string {
  const fence = fenceFor(text, '`', 1);
  // A space keeps a backtick at either end from joining the fence.
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

const plainText = (node: DocNode): string =>
  node.text ?? (node.content ?? []).map(plainText).join('');

/**
 * Inline content with marks kept open across neighbouring text, so
 * "**bold *and italic***" doesn't become "**bold ****_and italic_**".
 */
function inline(node: DocNode, ctx: MarkdownContext): string {
  let out = '';
  const open: Mark[] = [];
  let trailing = '';

  const closeTo = (keep: number): void => {
    while (open.length > keep) {
      const mark = open.pop();
      if (mark) out += closeMark(mark);
    }
  };

  for (const child of node.content ?? []) {
    if (child.type !== 'text') {
      const spec = blockSpec(child.type);
      closeTo(0);
      out += trailing + (spec?.markdown?.(child, ctx) ?? '');
      trailing = '';
      continue;
    }
    const text = child.text ?? '';
    if (text === '') continue;
    // Marks already open stay outermost, so they don't have to close and reopen.
    const openIndex = (mark: Mark): number => {
      const index = open.findIndex((o) => sameMark(o, mark));
      return index === -1 ? open.length : index;
    };
    const marks = writableMarks(child).sort((a, b) => openIndex(a) - openIndex(b));
    const isCode = (child.marks ?? []).some((mark) => mark.type === 'code');

    let keep = 0;
    while (keep < open.length && keep < marks.length) {
      const a = open[keep];
      const b = marks[keep];
      if (!a || !b || !sameMark(a, b)) break;
      keep++;
    }
    closeTo(keep);

    // Spaces stay outside the marks: "** bold**" isn't bold in Markdown.
    const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text);
    const lead = match?.[1] ?? '';
    const core = match?.[2] ?? text;
    out += trailing + lead;
    trailing = match?.[3] ?? '';
    if (core === '') continue;
    for (const mark of marks.slice(keep)) {
      out += openMark(mark);
      open.push(mark);
    }
    out += isCode ? codeSpan(core) : escapeText(core);
  }
  closeTo(0);
  return escapeLineStart(out + trailing);
}

function blocks(node: DocNode, ctx: MarkdownContext): string {
  return (node.content ?? [])
    .map((child) => block(child, ctx))
    .filter((text) => text !== '')
    .join('\n\n');
}

function block(node: DocNode, ctx: MarkdownContext): string {
  const spec = blockSpec(node.type);
  // Unknown blocks are skipped, as the renderer does.
  if (!spec) return '';
  return spec.markdown ? spec.markdown(node, ctx) : ctx.blocks(node);
}

/** YAML front matter, with values written as JSON strings (which YAML reads too). */
function frontMatter(meta: { title: string; description: string }): string {
  const lines = [`title: ${JSON.stringify(meta.title)}`];
  if (meta.description) lines.push(`description: ${JSON.stringify(meta.description)}`);
  return `---\n${lines.join('\n')}\n---\n\n`;
}

export function toMarkdown(
  doc: DocNode | string,
  meta?: { title: string; description: string },
): string {
  const ctx: MarkdownContext = {
    blocks: (node) => blocks(node, ctx),
    inline: (node) => inline(node, ctx),
    text: plainText,
  };
  const body = blocks(parseDocument(doc), ctx);
  return `${meta ? frontMatter(meta) : ''}${body}\n`;
}
