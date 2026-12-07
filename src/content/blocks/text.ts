/**
 * Basic text blocks: paragraph, heading (H2–H4), quote, divider, line break.
 */
import { escapeHtml } from '../../shared/html.js';
import { prefixLines } from '../markdown-syntax.js';
import { attrInt, type BlockSpec } from '../types.js';

export const paragraph: BlockSpec = {
  type: 'paragraph',
  block: true,
  render: (node, ctx) => `<p>${ctx.children(node)}</p>`,
  markdown: (node, ctx) => ctx.inline(node),
};

/**
 * H1 is the page title, so content headings are H2–H4: a level 1 becomes 2,
 * anything deeper than 4 becomes 4. Each heading gets an id and a link to
 * itself, so readers can share a link to a section.
 */
export const heading: BlockSpec = {
  type: 'heading',
  block: true,
  render(node, ctx) {
    const level = attrInt(node, 'level', 2, 2, 4);
    const id = ctx.addHeading(ctx.text(node), level);
    const anchor = `<a class="anchor" href="#${id}" aria-label="${escapeHtml(ctx.labels.anchor)}">#</a>`;
    return `<h${level} id="${id}">${ctx.children(node)}${anchor}</h${level}>`;
  },
  markdown(node, ctx) {
    const level = attrInt(node, 'level', 2, 2, 4);
    // A heading is one line: line breaks inside it become spaces.
    const text = ctx.inline(node).replace(/\\\n/g, ' ');
    return `${'#'.repeat(level)} ${text}`;
  },
};

export const blockquote: BlockSpec = {
  type: 'blockquote',
  block: true,
  render: (node, ctx) => `<blockquote>${ctx.children(node)}</blockquote>`,
  markdown: (node, ctx) => prefixLines(ctx.blocks(node), '> '),
};

export const horizontalRule: BlockSpec = {
  type: 'horizontalRule',
  block: true,
  render: () => '<hr>',
  markdown: () => '---',
};

export const hardBreak: BlockSpec = {
  type: 'hardBreak',
  block: false,
  render: () => '<br>',
  markdown: () => '\\\n',
};
