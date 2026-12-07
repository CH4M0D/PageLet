/**
 * Bulleted, numbered and task (checkbox) lists.
 */
import { hangingIndent } from '../markdown-syntax.js';
import { attrInt, type BlockSpec, type DocNode, type MarkdownContext } from '../types.js';

/** Items one per line; an item's further blocks are indented under its marker. */
function listMarkdown(
  node: DocNode,
  ctx: MarkdownContext,
  marker: (item: DocNode, index: number) => string,
): string {
  return (node.content ?? [])
    .map((item, index) => hangingIndent(ctx.blocks(item), marker(item, index)))
    .join('\n');
}

export const bulletList: BlockSpec = {
  type: 'bulletList',
  block: true,
  render: (node, ctx) => `<ul>${ctx.children(node)}</ul>`,
  markdown: (node, ctx) => listMarkdown(node, ctx, () => '- '),
};

export const orderedList: BlockSpec = {
  type: 'orderedList',
  block: true,
  render(node, ctx) {
    const start = attrInt(node, 'start', 1, 0, 100_000);
    return `<ol${start === 1 ? '' : ` start="${start}"`}>${ctx.children(node)}</ol>`;
  },
  markdown(node, ctx) {
    const start = attrInt(node, 'start', 1, 0, 100_000);
    return listMarkdown(node, ctx, (_item, index) => `${start + index}. `);
  },
};

export const listItem: BlockSpec = {
  type: 'listItem',
  block: true,
  render: (node, ctx) => `<li>${ctx.children(node)}</li>`,
};

export const taskList: BlockSpec = {
  type: 'taskList',
  block: true,
  render: (node, ctx) => `<ul class="tasks">${ctx.children(node)}</ul>`,
  markdown: (node, ctx) =>
    listMarkdown(node, ctx, (item) => (item.attrs?.checked === true ? '- [x] ' : '- [ ] ')),
};

/** Readers see the checkbox state but can't change it, so it is disabled. */
export const taskItem: BlockSpec = {
  type: 'taskItem',
  block: true,
  render(node, ctx) {
    const checked = node.attrs?.checked === true;
    return (
      `<li class="tasks__item${checked ? ' tasks__item--done' : ''}">` +
      `<input type="checkbox" disabled${checked ? ' checked' : ''}>` +
      `<div class="tasks__body">${ctx.children(node)}</div></li>`
    );
  },
};
