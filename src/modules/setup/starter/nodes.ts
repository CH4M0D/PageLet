/**
 * Small builders for writing example content as code instead of raw
 * Tiptap JSON. Only used by the starter content.
 */
import type { DocNode, Mark } from '../../../content/types.js';

export type Inline = string | DocNode;

export interface StarterPage {
  title: string;
  description: string;
  content: DocNode[];
  children?: StarterPage[];
  /** Left as a draft, to show that drafts stay hidden from readers. */
  draft?: boolean;
}

export interface StarterSpace {
  title: string;
  slug: string;
  description: string;
  icon: string;
  visibility?: 'public' | 'private';
  pages: StarterPage[];
}

const inline = (items: readonly Inline[]): DocNode[] =>
  items.map((item) => (typeof item === 'string' ? { type: 'text', text: item } : item));

const marked = (text: string, ...marks: Mark[]): DocNode => ({ type: 'text', text, marks });

export const b = (text: string): DocNode => marked(text, { type: 'bold' });
export const i = (text: string): DocNode => marked(text, { type: 'italic' });
export const s = (text: string): DocNode => marked(text, { type: 'strike' });
export const c = (text: string): DocNode => marked(text, { type: 'code' });
export const mark = (text: string): DocNode => marked(text, { type: 'highlight' });
export const a = (text: string, href: string): DocNode =>
  marked(text, { type: 'link', attrs: { href } });

export const p = (...items: Inline[]): DocNode => ({ type: 'paragraph', content: inline(items) });

export const h = (level: 2 | 3 | 4, text: string): DocNode => ({
  type: 'heading',
  attrs: { level },
  content: inline([text]),
});

/** A list item holds one paragraph; pass an array to mix plain and formatted text. */
type ListItem = Inline | Inline[];

const item = (value: ListItem): DocNode => ({
  type: 'listItem',
  content: [Array.isArray(value) ? p(...value) : p(value)],
});

export const ul = (...items: ListItem[]): DocNode => ({
  type: 'bulletList',
  content: items.map(item),
});
export const ol = (...items: ListItem[]): DocNode => ({
  type: 'orderedList',
  content: items.map(item),
});

export const tasks = (...items: [boolean, string][]): DocNode => ({
  type: 'taskList',
  content: items.map(([checked, text]) => ({
    type: 'taskItem',
    attrs: { checked },
    content: [p(text)],
  })),
});

export const code = (language: string, text: string, filename = ''): DocNode => ({
  type: 'codeBlock',
  attrs: { language, filename },
  content: [{ type: 'text', text }],
});

export const callout = (
  kind: 'info' | 'tip' | 'warning' | 'danger',
  ...content: DocNode[]
): DocNode => ({
  type: 'callout',
  attrs: { kind },
  content,
});

/** A closed-by-default block: hints, solutions and flags. */
export const spoiler = (summary: string, ...content: DocNode[]): DocNode => ({
  type: 'details',
  content: [
    { type: 'detailsSummary', content: inline([summary]) },
    { type: 'detailsContent', content },
  ],
});

export const quote = (...content: DocNode[]): DocNode => ({ type: 'blockquote', content });

export const hr = (): DocNode => ({ type: 'horizontalRule' });

/** First row is the header row. */
export const table = (header: string[], ...rows: Inline[][]): DocNode => ({
  type: 'table',
  content: [
    {
      type: 'tableRow',
      content: header.map((cell) => ({ type: 'tableHeader', content: [p(cell)] })),
    },
    ...rows.map((row) => ({
      type: 'tableRow',
      content: row.map((cell) => ({ type: 'tableCell', content: [p(cell)] })),
    })),
  ],
});
