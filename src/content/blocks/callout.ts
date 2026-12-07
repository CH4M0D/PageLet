/**
 * Callouts (info, tip, warning, danger) and expandable spoiler blocks.
 *
 * Spoilers use <details>, which is closed by default and works without
 * JavaScript, which matters for hints, solutions and flags in CTF writeups.
 * They follow Tiptap's Details extension: details > detailsSummary + detailsContent.
 */
import { escapeHtml } from '../../shared/html.js';
import { CALLOUT_ALERTS, prefixLines } from '../markdown-syntax.js';
import {
  attrString,
  CALLOUT_KINDS,
  type BlockSpec,
  type CalloutKind,
  type DocNode,
} from '../types.js';

function calloutKind(node: DocNode): CalloutKind {
  const raw = attrString(node, 'kind', 'info');
  return (CALLOUT_KINDS as readonly string[]).includes(raw) ? (raw as CalloutKind) : 'info';
}

export const callout: BlockSpec = {
  type: 'callout',
  block: true,
  render(node, ctx) {
    const kind = calloutKind(node);
    return (
      `<aside class="callout callout--${kind}">` +
      `<p class="callout__label">${escapeHtml(ctx.labels.callout[kind])}</p>` +
      `<div class="callout__body">${ctx.children(node)}</div></aside>`
    );
  },
  /** A GitHub alert: "> [!TIP]" followed by the quoted body. */
  markdown: (node, ctx) =>
    prefixLines(`[!${CALLOUT_ALERTS[calloutKind(node)]}]\n${ctx.blocks(node)}`, '> '),
};

export const details: BlockSpec = {
  type: 'details',
  block: true,
  render: (node, ctx) => `<details class="spoiler">${ctx.children(node)}</details>`,
  /** HTML, as GitHub writes it; the importer reads exactly this shape back. */
  markdown(node, ctx) {
    const summary = node.content?.find((child) => child.type === 'detailsSummary');
    const body = node.content?.find((child) => child.type === 'detailsContent');
    const text = summary ? ctx.text(summary).replace(/\s+/g, ' ').trim() : '';
    return (
      `<details>\n<summary>${escapeHtml(text)}</summary>\n\n` +
      `${body ? ctx.blocks(body) : ''}\n\n</details>`
    );
  },
};

export const detailsSummary: BlockSpec = {
  type: 'detailsSummary',
  block: true,
  render: (node, ctx) => `<summary>${ctx.children(node)}</summary>`,
};

export const detailsContent: BlockSpec = {
  type: 'detailsContent',
  block: true,
  render: (node, ctx) => `<div class="spoiler__body">${ctx.children(node)}</div>`,
};
