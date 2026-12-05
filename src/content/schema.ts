/**
 * Turns untrusted input into a well-formed document tree.
 *
 * Anything that isn't shaped like a node is dropped, and documents are
 * capped in depth and size so a hostile document can't exhaust memory or
 * the call stack. Which node *types* are allowed is decided later, by the
 * block allow-list in blocks/index.ts.
 */
import type { DocNode, Mark } from './types.js';

export const MAX_DEPTH = 40;
export const MAX_NODES = 50_000;
const MAX_TEXT = 100_000;

export const EMPTY_DOC: DocNode = { type: 'doc', content: [] };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function cleanAttrs(value: unknown): Record<string, unknown> | undefined {
  if (!isRecord(value)) return undefined;
  // Attributes are plain scalars; nested objects are never needed by our blocks.
  const attrs: Record<string, unknown> = {};
  for (const [key, attr] of Object.entries(value)) {
    if (['string', 'number', 'boolean'].includes(typeof attr) || attr === null) attrs[key] = attr;
  }
  return attrs;
}

function cleanMarks(value: unknown): Mark[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const marks = value
    .filter(isRecord)
    .filter(
      (mark): mark is Record<string, unknown> & { type: string } => typeof mark.type === 'string',
    )
    .slice(0, 10)
    .map((mark) => {
      const attrs = cleanAttrs(mark.attrs);
      return attrs ? { type: mark.type, attrs } : { type: mark.type };
    });
  return marks.length ? marks : undefined;
}

export function parseDocument(input: unknown): DocNode {
  let raw = input;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return EMPTY_DOC;
    }
  }

  let count = 0;
  const clean = (value: unknown, depth: number): DocNode | undefined => {
    if (!isRecord(value) || typeof value.type !== 'string' || depth > MAX_DEPTH) return undefined;
    if (++count > MAX_NODES) return undefined;

    const node: DocNode = { type: value.type };
    const attrs = cleanAttrs(value.attrs);
    if (attrs) node.attrs = attrs;
    if (typeof value.text === 'string') node.text = value.text.slice(0, MAX_TEXT);
    const marks = cleanMarks(value.marks);
    if (marks) node.marks = marks;
    if (Array.isArray(value.content)) {
      node.content = value.content
        .map((child) => clean(child, depth + 1))
        .filter((child): child is DocNode => child !== undefined);
    }
    return node;
  };

  const doc = clean(raw, 0);
  return doc?.type === 'doc' ? doc : EMPTY_DOC;
}
