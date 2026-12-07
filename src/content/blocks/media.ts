/**
 * Images and tables.
 *
 * Images: only http(s) or same-site URLs; width is normal, wide or full.
 * Tables: wrapped so wide tables scroll sideways instead of stretching the page.
 */
import { escapeHtml } from '../../shared/html.js';
import { escapeText, markdownUrl } from '../markdown-syntax.js';
import {
  attrInt,
  attrString,
  type BlockSpec,
  type DocNode,
  type MarkdownContext,
} from '../types.js';
import { safeUrl } from '../urls.js';

const IMAGE_WIDTHS = ['normal', 'wide', 'full'] as const;

export const image: BlockSpec = {
  type: 'image',
  block: true,
  render(node) {
    const src = safeUrl(attrString(node, 'src'), 'image');
    if (!src) return '';
    const alt = attrString(node, 'alt').slice(0, 500);
    const caption = attrString(node, 'caption').trim().slice(0, 500);
    const rawWidth = attrString(node, 'width', 'normal');
    const width = (IMAGE_WIDTHS as readonly string[]).includes(rawWidth) ? rawWidth : 'normal';
    const w = attrInt(node, 'naturalWidth', 0, 0, 10_000);
    const h = attrInt(node, 'naturalHeight', 0, 0, 10_000);
    // Known dimensions let the browser reserve space, so text doesn't jump while loading.
    const size = w && h ? ` width="${w}" height="${h}"` : '';
    return (
      `<figure class="image image--${width}">` +
      `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}"${size} loading="lazy" decoding="async">` +
      (caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : '') +
      `</figure>`
    );
  },
  /** ![alt](src "caption"). The width (normal, wide, full) has no Markdown form. */
  markdown(node) {
    const src = safeUrl(attrString(node, 'src'), 'image');
    if (!src) return '';
    const alt = escapeText(attrString(node, 'alt').replace(/\s+/g, ' ').trim());
    const caption = attrString(node, 'caption').replace(/\s+/g, ' ').trim();
    const title = caption ? ` "${caption.replace(/["\\]/g, '\\$&')}"` : '';
    return `![${alt}](${markdownUrl(src)}${title})`;
  },
};

/** One table row in GitHub's pipe syntax; a cell's blocks share one line. */
function tableRowMarkdown(row: DocNode, ctx: MarkdownContext): string {
  const cells = (row.content ?? []).map((cell) =>
    (cell.content ?? [])
      .map((block) => (block.type === 'paragraph' ? ctx.inline(block) : ctx.text(block)))
      .join(' ')
      .replace(/\\\n/g, ' ')
      .replace(/\n/g, ' ')
      // Text already has its pipes escaped; code spans don't, but need it in a table.
      .replace(/(?<!\\)\|/g, '\\|')
      .trim(),
  );
  return `| ${cells.join(' | ')} |`;
}

export const table: BlockSpec = {
  type: 'table',
  block: true,
  render: (node, ctx) => `<div class="table-wrap"><table>${ctx.children(node)}</table></div>`,
  /**
   * The first row is the header, as Markdown requires one. Merged cells have
   * no Markdown form and come out as single cells.
   */
  markdown(node, ctx) {
    const rows = node.content ?? [];
    const [head, ...body] = rows;
    if (!head) return '';
    const columns = Math.max(1, ...rows.map((row) => row.content?.length ?? 0));
    const pad = (line: string, count: number): string =>
      count < columns ? line + ' |'.repeat(columns - count) : line;
    const lines = [
      pad(tableRowMarkdown(head, ctx), head.content?.length ?? 0),
      `|${' --- |'.repeat(columns)}`,
      ...body.map((row) => pad(tableRowMarkdown(row, ctx), row.content?.length ?? 0)),
    ];
    return lines.join('\n');
  },
};

export const tableRow: BlockSpec = {
  type: 'tableRow',
  block: true,
  render: (node, ctx) => `<tr>${ctx.children(node)}</tr>`,
};

function cell(tag: 'th' | 'td'): BlockSpec['render'] {
  return (node, ctx) => {
    const colspan = attrInt(node, 'colspan', 1, 1, 50);
    const rowspan = attrInt(node, 'rowspan', 1, 1, 500);
    const spans =
      (colspan > 1 ? ` colspan="${colspan}"` : '') + (rowspan > 1 ? ` rowspan="${rowspan}"` : '');
    const scope = tag === 'th' ? ' scope="col"' : '';
    return `<${tag}${scope}${spans}>${ctx.children(node)}</${tag}>`;
  };
}

export const tableHeader: BlockSpec = { type: 'tableHeader', block: true, render: cell('th') };
export const tableCell: BlockSpec = { type: 'tableCell', block: true, render: cell('td') };
