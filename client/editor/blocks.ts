/**
 * The blocks people can add, shared by the "/" menu and the "+" button.
 * Each item turns the current (empty) block into the chosen kind, or adds
 * the block at the cursor.
 */
import type { Editor } from '@tiptap/core';
import type { CalloutKind } from './nodes.js';

export interface BlockItem {
  id: string;
  label: string;
  /** Extra English words that find the item, whatever the interface language. */
  keywords: string;
  icon: string;
  run: (editor: Editor) => void;
}

type Label = (key: string) => string;

const callout = (kind: CalloutKind, label: string, icon: string): BlockItem => ({
  id: `callout-${kind}`,
  label,
  keywords: `callout admonition box ${kind}`,
  icon,
  run: (editor) => editor.chain().focus().setCallout(kind).run(),
});

/** Blocks that need more than the editor, like a dialog to choose an image. */
export interface BlockActions {
  chooseImage?: (editor: Editor) => void;
}

export function blockItems(label: Label, actions: BlockActions = {}): BlockItem[] {
  const heading = (level: 2 | 3 | 4, key: string, icon: string): BlockItem => ({
    id: `heading${level}`,
    label: label(key),
    keywords: `heading title h${level}`,
    icon,
    run: (editor) => editor.chain().focus().setHeading({ level }).run(),
  });

  return [
    {
      id: 'paragraph',
      label: label('blocks.paragraph'),
      keywords: 'text paragraph plain',
      icon: '¶',
      run: (editor) => editor.chain().focus().setParagraph().run(),
    },
    heading(2, 'blocks.heading2', 'H2'),
    heading(3, 'blocks.heading3', 'H3'),
    heading(4, 'blocks.heading4', 'H4'),
    {
      id: 'bulletList',
      label: label('blocks.bulletList'),
      keywords: 'bullet list unordered ul',
      icon: '•',
      run: (editor) => editor.chain().focus().toggleBulletList().run(),
    },
    {
      id: 'orderedList',
      label: label('blocks.orderedList'),
      keywords: 'numbered ordered list ol steps',
      icon: '1.',
      run: (editor) => editor.chain().focus().toggleOrderedList().run(),
    },
    {
      id: 'taskList',
      label: label('blocks.taskList'),
      keywords: 'task todo checkbox checklist',
      icon: '☑',
      run: (editor) => editor.chain().focus().toggleTaskList().run(),
    },
    {
      id: 'codeBlock',
      label: label('blocks.codeBlock'),
      keywords: 'code snippet terminal shell pre',
      icon: '</>',
      run: (editor) => editor.chain().focus().setCodeBlock({ language: 'plaintext' }).run(),
    },
    callout('info', label('blocks.calloutInfo'), 'ⓘ'),
    callout('tip', label('blocks.calloutTip'), '✓'),
    callout('warning', label('blocks.calloutWarning'), '!'),
    callout('danger', label('blocks.calloutDanger'), '⚠'),
    {
      id: 'details',
      label: label('blocks.details'),
      keywords: 'details spoiler hint solution flag collapse toggle expand hidden',
      icon: '▸',
      // Opened, so what comes next can be typed straight into the hidden part.
      run: (editor) =>
        editor
          .chain()
          .focus()
          .setDetails()
          .insertContent(label('spoilerSummary'))
          .updateAttributes('details', { open: true })
          .run(),
    },
    {
      id: 'blockquote',
      label: label('blocks.blockquote'),
      keywords: 'quote blockquote citation',
      icon: '❝',
      run: (editor) => editor.chain().focus().setBlockquote().run(),
    },
    {
      id: 'table',
      label: label('blocks.table'),
      keywords: 'table grid columns rows',
      icon: '▦',
      run: (editor) =>
        editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    },
    ...(actions.chooseImage
      ? [
          {
            id: 'image',
            label: label('blocks.image'),
            keywords: 'image picture photo screenshot diagram upload media',
            icon: '▣',
            run: actions.chooseImage,
          },
        ]
      : []),
    {
      id: 'video',
      label: label('blocks.video'),
      keywords: 'video youtube vimeo embed movie clip watch',
      icon: '▶',
      run: (editor) => editor.chain().focus().insertVideo().run(),
    },
    {
      id: 'horizontalRule',
      label: label('blocks.horizontalRule'),
      keywords: 'divider separator line hr rule',
      icon: '―',
      run: (editor) => editor.chain().focus().setHorizontalRule().run(),
    },
  ];
}

/** Items whose label or keywords contain every word typed after "/". */
export function filterBlocks(items: BlockItem[], query: string): BlockItem[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    const haystack = `${item.label} ${item.keywords}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}
