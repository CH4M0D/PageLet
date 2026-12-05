/**
 * Callouts (info, tip, warning, danger) and expandable spoiler blocks.
 *
 * Spoilers use <details>, which is closed by default and works without
 * JavaScript, which matters for hints, solutions and flags in CTF writeups.
 * They follow Tiptap's Details extension: details > detailsSummary + detailsContent.
 */
import { escapeHtml } from '../../shared/html.js';
import { attrString, CALLOUT_KINDS, type BlockSpec, type CalloutKind } from '../types.js';

export const callout: BlockSpec = {
  type: 'callout',
  block: true,
  render(node, ctx) {
    const raw = attrString(node, 'kind', 'info');
    const kind: CalloutKind = (CALLOUT_KINDS as readonly string[]).includes(raw)
      ? (raw as CalloutKind)
      : 'info';
    return (
      `<aside class="callout callout--${kind}">` +
      `<p class="callout__label">${escapeHtml(ctx.labels.callout[kind])}</p>` +
      `<div class="callout__body">${ctx.children(node)}</div></aside>`
    );
  },
};

export const details: BlockSpec = {
  type: 'details',
  block: true,
  render: (node, ctx) => `<details class="spoiler">${ctx.children(node)}</details>`,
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
