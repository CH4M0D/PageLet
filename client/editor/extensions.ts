/**
 * The editor's schema: exactly the blocks and marks the renderer accepts
 * (src/content/blocks/ and src/content/marks.ts), nothing more. Anything the
 * renderer would drop isn't offered here, so what you write is what publishes.
 */
import type { AnyExtension } from '@tiptap/core';
import { BubbleMenu } from '@tiptap/extension-bubble-menu';
import { Details, DetailsContent, DetailsSummary } from '@tiptap/extension-details';
import { Highlight } from '@tiptap/extension-highlight';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table';
import { Placeholder } from '@tiptap/extensions';
import { StarterKit } from '@tiptap/starter-kit';
import type { BlockItem } from './blocks.js';
import { blockCommands } from './block-commands.js';
import { CodeHighlight } from './highlight.js';
import { Callout, CodeBlockWithFilename, Figure, type CodeBlockOptions } from './nodes.js';
import { slashMenu } from './slash-menu.js';
import { Video, type VideoOptions } from './video.js';

export function editorExtensions(options: {
  placeholder: string;
  blocks: BlockItem[];
  noResults: string;
  formatBar: HTMLElement;
  code: CodeBlockOptions;
  video: VideoOptions;
}): AnyExtension[] {
  return [
    StarterKit.configure({
      // H1 is the page title; content headings are H2–H4.
      heading: { levels: [2, 3, 4] },
      // Replaced below by a version that also stores a file name.
      codeBlock: false,
      // The renderer has no underline: it would vanish on publish.
      underline: false,
      link: {
        openOnClick: false,
        autolink: true,
        // Same rule as the renderer's URL allow-list.
        protocols: ['http', 'https', 'mailto'],
        isAllowedUri: (url) => /^(https?:|mailto:|\/(?!\/)|#|\.\.?\/)/i.test(url.trim()),
      },
    }),
    CodeBlockWithFilename.configure({
      defaultLanguage: 'plaintext',
      enableTabIndentation: true,
      ...options.code,
    }),
    CodeHighlight,
    Highlight,
    TaskList,
    TaskItem.configure({ nested: true }),
    Callout,
    // persist: keeps the open/closed state while editing; readers always start closed.
    Details.configure({ persist: true }),
    DetailsSummary,
    DetailsContent,
    Table.configure({ resizable: false }),
    TableRow,
    TableHeader,
    TableCell,
    Figure,
    Video.configure(options.video),
    Placeholder.configure({ placeholder: options.placeholder }),
    slashMenu(options.blocks, options.noResults),
    BubbleMenu.configure({
      element: options.formatBar,
      // Text formatting only makes sense on selected text outside code blocks.
      shouldShow: ({ editor, from, to }) =>
        from !== to &&
        !editor.isActive('codeBlock') &&
        !editor.isActive('image') &&
        !editor.isActive('video'),
    }),
    blockCommands,
  ];
}
