/**
 * Images and tables.
 *
 * Images: only http(s) or same-site URLs; width is normal, wide or full.
 * Tables: wrapped so wide tables scroll sideways instead of stretching the page.
 */
import { escapeHtml } from '../../shared/html.js';
import { attrInt, attrString, type BlockSpec } from '../types.js';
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
};

export const table: BlockSpec = {
  type: 'table',
  block: true,
  render: (node, ctx) => `<div class="table-wrap"><table>${ctx.children(node)}</table></div>`,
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
