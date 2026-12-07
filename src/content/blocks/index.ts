/**
 * The block allow-list. A node type not listed here is never rendered.
 * To add a block type, see docs/dev/adding-a-block.md.
 */
import type { BlockSpec } from '../types.js';
import { callout, details, detailsContent, detailsSummary } from './callout.js';
import { codeBlock } from './code-block.js';
import { bulletList, listItem, orderedList, taskItem, taskList } from './lists.js';
import { image, table, tableCell, tableHeader, tableRow } from './media.js';
import { blockquote, hardBreak, heading, horizontalRule, paragraph } from './text.js';
import { video } from './video.js';

export const BLOCKS: readonly BlockSpec[] = [
  paragraph,
  heading,
  blockquote,
  horizontalRule,
  hardBreak,
  bulletList,
  orderedList,
  listItem,
  taskList,
  taskItem,
  codeBlock,
  callout,
  details,
  detailsSummary,
  detailsContent,
  image,
  video,
  table,
  tableRow,
  tableHeader,
  tableCell,
];

const byType = new Map(BLOCKS.map((spec) => [spec.type, spec]));

export function blockSpec(type: string): BlockSpec | undefined {
  return byType.get(type);
}
