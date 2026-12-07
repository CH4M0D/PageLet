/**
 * Markdown → page content, for "Import Markdown".
 *
 * markdown-it parses the file; its tokens are turned into the same JSON the
 * editor writes, and the result still goes through parseDocument and the
 * block allow-list like any other content, so an imported file can't add
 * anything the editor couldn't. Raw HTML is never kept as HTML: it shows as
 * text, except the <details>/<summary> pair the exporter writes.
 *
 * Understood beyond CommonMark: tables, ~~strikethrough~~, ==highlight==,
 * task lists ("- [x]"), GitHub alerts ("> [!TIP]") as callouts, a code
 * block's file name (```bash title="setup.sh"), a YouTube or Vimeo link on
 * a line of its own as a video, and YAML front matter with title and
 * description.
 */
import MarkdownIt, { type Token } from 'markdown-it';
import { codeLanguage } from './languages.js';
import { CALLOUT_ALERTS } from './markdown-syntax.js';
import { MAX_DEPTH, parseDocument } from './schema.js';
import type { CalloutKind, DocNode, Mark } from './types.js';
import { safeUrl } from './urls.js';
import { parseVideoUrl, videoWatchUrl } from './video.js';

export interface ImportedPage {
  /** From the front matter or a leading "# Title"; undefined if the file has neither. */
  title: string | undefined;
  description: string;
  doc: DocNode;
}

const parser = new MarkdownIt('default', {
  html: true,
  linkify: false,
  typographer: false,
  maxNesting: MAX_DEPTH,
});

const ALERT_KINDS: Record<string, CalloutKind> = {
  ...Object.fromEntries(
    Object.entries(CALLOUT_ALERTS).map(([kind, alert]) => [alert, kind as CalloutKind]),
  ),
  IMPORTANT: 'info',
};

/** Blocks that must hold at least one block, as the editor requires. */
const NEEDS_BLOCK = new Set([
  'blockquote',
  'callout',
  'detailsContent',
  'tableCell',
  'tableHeader',
  'listItem',
  'taskItem',
]);

function readFrontMatter(source: string): { meta: Record<string, string>; body: string } {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const match = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
  if (!match) return { meta: {}, body: text };
  const meta: Record<string, string> = {};
  for (const line of (match[1] ?? '').split('\n')) {
    const field = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!field?.[1]) continue;
    const raw = (field[2] ?? '').trim();
    let value = raw;
    if (raw.startsWith('"')) {
      try {
        const parsed: unknown = JSON.parse(raw);
        value = typeof parsed === 'string' ? parsed : raw;
      } catch {
        value = raw.replace(/^"|"$/g, '');
      }
    } else if (raw.startsWith("'") && raw.endsWith("'") && raw.length > 1) {
      value = raw.slice(1, -1).replace(/''/g, "'");
    }
    meta[field[1].toLowerCase()] = value;
  }
  return { meta, body: text.slice(match[0].length) };
}

const decodeEntities = (text: string): string =>
  text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');

const plain = (tokens: readonly Token[] | null): string =>
  (tokens ?? []).map((t) => (t.children ? plain(t.children) : t.content)).join('');

const sameMarks = (a: Mark[] | undefined, b: Mark[] | undefined): boolean =>
  JSON.stringify(a ?? []) === JSON.stringify(b ?? []);

/** Joins neighbouring text with the same marks, so "[", " ] task" becomes "[ ] task". */
function mergeText(nodes: DocNode[]): DocNode[] {
  const out: DocNode[] = [];
  for (const node of nodes) {
    const last = out.at(-1);
    if (node.type === 'text' && last?.type === 'text' && sameMarks(last.marks, node.marks)) {
      last.text = (last.text ?? '') + (node.text ?? '');
    } else {
      out.push(node);
    }
  }
  return out;
}

/** Inline tokens → text nodes with marks, line breaks, and image blocks. */
function convertInline(tokens: readonly Token[]): DocNode[] {
  const out: DocNode[] = [];
  // null stands for a link we refused: its text stays, unlinked.
  const marks: (Mark | null)[] = [];

  const pushText = (text: string, only?: Mark): void => {
    if (text === '') return;
    const active = only ? [only] : marks.filter((mark): mark is Mark => mark !== null);
    const add = (value: string, extra: Mark[]): void => {
      if (value === '') return;
      const all = [...active, ...extra];
      out.push(
        all.length ? { type: 'text', text: value, marks: all } : { type: 'text', text: value },
      );
    };
    if (only) {
      add(text, []);
      return;
    }
    // ==highlight== isn't in CommonMark; it's read from plain text.
    let at = 0;
    for (const match of text.matchAll(/==(?=\S)([\s\S]*?\S)==/g)) {
      add(text.slice(at, match.index), []);
      add(match[1] ?? '', [{ type: 'highlight' }]);
      at = match.index + match[0].length;
    }
    add(text.slice(at), []);
  };

  const closeMark = (type: string): void => {
    for (let i = marks.length - 1; i >= 0; i--) {
      const mark = marks[i];
      if ((mark === null && type === 'link') || mark?.type === type) {
        marks.splice(i, 1);
        return;
      }
    }
  };

  for (const token of tokens) {
    switch (token.type) {
      case 'text':
      case 'html_inline':
        pushText(token.content);
        break;
      case 'strong_open':
        marks.push({ type: 'bold' });
        break;
      case 'em_open':
        marks.push({ type: 'italic' });
        break;
      case 's_open':
        marks.push({ type: 'strike' });
        break;
      case 'strong_close':
        closeMark('bold');
        break;
      case 'em_close':
        closeMark('italic');
        break;
      case 's_close':
        closeMark('strike');
        break;
      case 'link_open': {
        const href = safeUrl(String(token.attrGet('href') ?? ''), 'link');
        marks.push(href ? { type: 'link', attrs: { href } } : null);
        break;
      }
      case 'link_close':
        closeMark('link');
        break;
      // Inline code takes no other formatting in the editor.
      case 'code_inline':
        pushText(token.content, { type: 'code' });
        break;
      case 'softbreak':
        pushText(' ');
        break;
      case 'hardbreak':
        out.push({ type: 'hardBreak' });
        break;
      case 'image': {
        const src = safeUrl(String(token.attrGet('src') ?? ''), 'image');
        const alt = plain(token.children).trim();
        if (src) {
          out.push({
            type: 'image',
            attrs: { src, alt, caption: String(token.attrGet('title') ?? ''), width: 'normal' },
          });
        } else {
          pushText(alt);
        }
        break;
      }
      default:
        pushText(token.content);
    }
  }
  return mergeText(out);
}

/**
 * A YouTube or Vimeo link alone in its paragraph ("<https://youtu.be/…>",
 * "[Title](https://vimeo.com/…)" or the bare address) is a video, as the
 * exporter writes it. A link inside a sentence stays a link.
 */
function videoBlock(content: DocNode[]): DocNode | undefined {
  const [only] = content;
  if (content.length !== 1 || only?.type !== 'text') return undefined;
  const text = only.text ?? '';
  const marks = only.marks ?? [];
  const link = marks.find((mark) => mark.type === 'link');
  if (marks.length !== (link ? 1 : 0)) return undefined;
  const linked = link?.attrs?.href;
  const href = link ? (typeof linked === 'string' ? linked : '') : text;
  if (!/^https?:\/\//i.test(href)) return undefined;
  const ref = parseVideoUrl(href);
  if (!ref) return undefined;
  const title = link && text.trim() !== href ? text.trim() : '';
  return { type: 'video', attrs: { url: videoWatchUrl(ref), title, thumbnail: '' } };
}

/** A paragraph's inline content, split around images (which are blocks here). */
function paragraphs(inline: DocNode[]): DocNode[] {
  const out: DocNode[] = [];
  let run: DocNode[] = [];
  // Only spaces and line breaks around an image aren't worth a paragraph.
  const flush = (evenIfEmpty: boolean): void => {
    const content = trimInline(run);
    run = [];
    const video = videoBlock(content);
    if (video) out.push(video);
    else if (content.length) out.push({ type: 'paragraph', content });
    else if (evenIfEmpty) out.push({ type: 'paragraph' });
  };
  for (const node of inline) {
    if (node.type === 'image') {
      flush(false);
      out.push(node);
    } else {
      run.push(node);
    }
  }
  flush(out.length === 0);
  return out;
}

/** Drops spaces and line breaks at either end of a run of inline nodes. */
function trimInline(nodes: DocNode[]): DocNode[] {
  const list = nodes.map((node) => ({ ...node }));
  while (list[0]?.type === 'hardBreak') list.shift();
  while (list.at(-1)?.type === 'hardBreak') list.pop();
  const first = list[0];
  if (first?.type === 'text') first.text = (first.text ?? '').trimStart();
  const last = list.at(-1);
  if (last?.type === 'text') last.text = (last.text ?? '').trimEnd();
  return list.filter((node) => node.type !== 'text' || node.text !== '');
}

/** Images can't sit inside a heading or a summary; their alt text does. */
const withoutImages = (nodes: DocNode[]): DocNode[] =>
  mergeText(
    nodes.map((node) =>
      node.type === 'image'
        ? { type: 'text', text: typeof node.attrs?.alt === 'string' ? node.attrs.alt : '' }
        : node,
    ),
  ).filter((node) => node.type !== 'text' || node.text !== '');

/** "> [!TIP]" at the start of a quote makes it a callout. */
function toCallout(quote: DocNode): void {
  const first = quote.content?.[0];
  const text = first?.type === 'paragraph' ? first.content?.[0] : undefined;
  const match = text?.type === 'text' ? /^\[!([A-Za-z]+)\][ \t]*/.exec(text.text ?? '') : null;
  const kind = match?.[1] ? ALERT_KINDS[match[1].toUpperCase()] : undefined;
  if (!first || !text || !match || !kind) return;
  text.text = (text.text ?? '').slice(match[0].length).trimStart();
  first.content = trimInline(first.content ?? []);
  if (first.content.length === 0) quote.content?.shift();
  quote.type = 'callout';
  quote.attrs = { kind };
}

/** A bulleted list whose items all start with "[ ]" or "[x]" is a task list. */
function toTaskList(list: DocNode): void {
  const items = list.content ?? [];
  const pattern = /^\[([ xX])\](?:[ \t]+|$)/;
  const leading = (item: DocNode): DocNode | undefined => {
    const first = item.content?.[0];
    const text = first?.type === 'paragraph' ? first.content?.[0] : undefined;
    return text?.type === 'text' && pattern.test(text.text ?? '') ? text : undefined;
  };
  if (items.length === 0 || !items.every((item) => leading(item))) return;
  list.type = 'taskList';
  for (const item of items) {
    const text = leading(item);
    if (!text) continue;
    const match = pattern.exec(text.text ?? '');
    text.text = (text.text ?? '').slice(match?.[0].length ?? 0);
    const paragraph = item.content?.[0];
    if (paragraph) paragraph.content = trimInline(paragraph.content ?? []);
    item.type = 'taskItem';
    item.attrs = { checked: match?.[1]?.toLowerCase() === 'x' };
  }
}

/** Makes every block hold what the editor expects (e.g. a list item starts with a paragraph). */
function fixUp(node: DocNode): DocNode {
  const content = node.content
    ?.map(fixUp)
    .map((child) =>
      child.type === 'paragraph' && child.content?.length === 0 ? { type: 'paragraph' } : child,
    );
  const fixed: DocNode = content ? { ...node, content } : { ...node };
  if (NEEDS_BLOCK.has(node.type) && !fixed.content?.length) fixed.content = [{ type: 'paragraph' }];
  if (
    (node.type === 'listItem' || node.type === 'taskItem') &&
    fixed.content?.[0]?.type !== 'paragraph'
  ) {
    fixed.content = [{ type: 'paragraph' }, ...(fixed.content ?? [])];
  }
  return fixed;
}

const DETAILS_HTML =
  /<details(?:\s[^>]*)?>|<\/details\s*>|<summary(?:\s[^>]*)?>([\s\S]*?)<\/summary\s*>/gi;

export function fromMarkdown(source: string): ImportedPage {
  const { meta, body } = readFrontMatter(source);
  const tokens = parser.parse(body, {});

  // "# Title" first in the file is the page title, unless the front matter has one.
  const fromMeta = meta.title?.trim();
  let title = fromMeta === '' ? undefined : fromMeta;
  let start = 0;
  if (!title && tokens[0]?.type === 'heading_open' && tokens[0].tag === 'h1') {
    title = plain(tokens[1]?.children ?? null).trim() || undefined;
    start = 3;
  }
  // H1 is the page title, so if the file uses H1 for sections, every level moves down one.
  const shift = tokens.slice(start).some((t) => t.type === 'heading_open' && t.tag === 'h1')
    ? 1
    : 0;

  const doc: DocNode = { type: 'doc', content: [] };
  const stack: DocNode[] = [doc];
  const top = (): DocNode => stack.at(-1) ?? doc;
  const add = (node: DocNode): void => {
    const parent = top();
    (parent.content ??= []).push(node);
  };
  const open = (node: DocNode): void => {
    add(node);
    stack.push(node);
  };
  /** Closes the innermost open node of this type (and anything left open inside it). */
  const close = (type: string): DocNode | undefined => {
    const index = stack.findLastIndex((node) => node.type === type);
    if (index <= 0) return undefined;
    const node = stack[index];
    stack.length = index;
    return node;
  };

  let heading: number | undefined;
  for (const token of tokens.slice(start)) {
    switch (token.type) {
      case 'paragraph_open':
      case 'paragraph_close':
      case 'thead_open':
      case 'thead_close':
      case 'tbody_open':
      case 'tbody_close':
        break;
      case 'heading_open':
        heading = Math.min(4, Math.max(2, Number(token.tag.slice(1)) + shift));
        break;
      case 'heading_close':
        heading = undefined;
        break;
      case 'inline': {
        const inline = convertInline(token.children ?? []);
        if (heading !== undefined) {
          add({
            type: 'heading',
            attrs: { level: heading },
            content: trimInline(withoutImages(inline)),
          });
        } else {
          for (const block of paragraphs(inline)) add(block);
        }
        break;
      }
      case 'blockquote_open':
        open({ type: 'blockquote', content: [] });
        break;
      case 'blockquote_close': {
        const quote = close('blockquote');
        if (quote) toCallout(quote);
        break;
      }
      case 'bullet_list_open':
        open({ type: 'bulletList', content: [] });
        break;
      case 'bullet_list_close': {
        const list = close('bulletList');
        if (list) toTaskList(list);
        break;
      }
      case 'ordered_list_open': {
        const first = Number(token.attrGet('start') ?? 1);
        open({
          type: 'orderedList',
          attrs: Number.isInteger(first) && first !== 1 ? { start: first } : {},
          content: [],
        });
        break;
      }
      case 'ordered_list_close':
        close('orderedList');
        break;
      case 'list_item_open':
        open({ type: 'listItem', content: [] });
        break;
      case 'list_item_close':
        close('listItem');
        break;
      case 'fence':
      case 'code_block': {
        const info = token.info.trim();
        const language = info.split(/\s+/)[0] ?? '';
        const filename = /\btitle=(?:"([^"]*)"|'([^']*)'|(\S+))/.exec(info);
        const code = token.content.replace(/\n$/, '');
        add({
          type: 'codeBlock',
          attrs: {
            language: language ? codeLanguage(language) : 'plaintext',
            filename: (filename?.[1] ?? filename?.[2] ?? filename?.[3] ?? '').slice(0, 200),
          },
          ...(code ? { content: [{ type: 'text', text: code }] } : {}),
        });
        break;
      }
      case 'hr':
        add({ type: 'horizontalRule' });
        break;
      case 'table_open':
        open({ type: 'table', content: [] });
        break;
      case 'table_close':
        close('table');
        break;
      case 'tr_open':
        open({ type: 'tableRow', content: [] });
        break;
      case 'tr_close':
        close('tableRow');
        break;
      case 'th_open':
        open({ type: 'tableHeader', content: [] });
        break;
      case 'th_close':
        close('tableHeader');
        break;
      case 'td_open':
        open({ type: 'tableCell', content: [] });
        break;
      case 'td_close':
        close('tableCell');
        break;
      case 'html_block': {
        // Only <details> and <summary> mean something; any other HTML is shown as text.
        const html = token.content;
        let at = 0;
        const asText = (text: string): void => {
          if (text.trim() !== '')
            add({ type: 'paragraph', content: [{ type: 'text', text: text.trim() }] });
        };
        for (const match of html.matchAll(DETAILS_HTML)) {
          asText(html.slice(at, match.index));
          at = match.index + match[0].length;
          const tag = match[0].toLowerCase();
          if (tag.startsWith('<details')) {
            open({
              type: 'details',
              content: [{ type: 'detailsSummary', content: [] }],
            });
            open({ type: 'detailsContent', content: [] });
          } else if (tag.startsWith('</details')) {
            close('details');
          } else {
            const parent = stack.at(-2);
            const summary = parent?.type === 'details' ? parent.content?.[0] : undefined;
            const text = decodeEntities((match[1] ?? '').replace(/<[^>]*>/g, ''))
              .replace(/\s+/g, ' ')
              .trim();
            if (summary?.type === 'detailsSummary' && top().content?.length === 0) {
              summary.content = text ? [{ type: 'text', text }] : [];
            } else {
              asText(match[0]);
            }
          }
        }
        asText(html.slice(at));
        break;
      }
      default:
        // Anything else markdown-it may produce is read as text.
        if (token.content.trim() !== '')
          add({ type: 'paragraph', content: [{ type: 'text', text: token.content }] });
    }
  }

  return {
    title: title?.slice(0, 150),
    description: (meta.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 300),
    doc: parseDocument(fixUp(doc)),
  };
}
