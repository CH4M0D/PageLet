/**
 * Editor blocks that Tiptap doesn't ship, or ships without the attributes
 * our renderer reads (src/content/blocks/). Node names and attribute names
 * here must match the renderer exactly, or content won't publish as typed.
 */
import { mergeAttributes, Node } from '@tiptap/core';
import { CodeBlock } from '@tiptap/extension-code-block';
import { Image } from '@tiptap/extension-image';

export const CALLOUT_KINDS = ['info', 'tip', 'warning', 'danger'] as const;
export type CalloutKind = (typeof CALLOUT_KINDS)[number];

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    callout: {
      /** Wraps the current blocks in a callout. */
      setCallout: (kind: CalloutKind) => ReturnType;
    };
  }
}

/** A box with a coloured border: note, tip, warning or danger. */
export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,

  addAttributes() {
    return {
      kind: {
        default: 'info',
        parseHTML: (element) => element.getAttribute('data-kind') ?? 'info',
        renderHTML: (attributes: { kind: string }) => ({
          'data-kind': attributes.kind,
          class: `callout callout--${attributes.kind}`,
        }),
      },
    };
  },

  parseHTML: () => [{ tag: 'aside[data-kind]' }],

  renderHTML: ({ HTMLAttributes }) => ['aside', mergeAttributes(HTMLAttributes), 0],

  addCommands() {
    return {
      setCallout:
        (kind) =>
        ({ commands }) =>
          commands.wrapIn(this.name, { kind }),
    };
  },
});

/** Code block with a file name shown in its header ("setup.sh"). */
export const CodeBlockWithFilename = CodeBlock.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      filename: {
        default: '',
        parseHTML: (element) => element.getAttribute('data-filename') ?? '',
        renderHTML: (attributes: { filename: string }) =>
          attributes.filename ? { 'data-filename': attributes.filename } : {},
      },
    };
  },
}).configure({ defaultLanguage: 'plaintext', enableTabIndentation: true });

/**
 * Images, as a block with caption and width. Inserting images arrives with
 * the media library (Phase 6); this keeps existing images editable.
 */
export const Figure = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      caption: { default: '' },
      width: { default: 'normal' },
      naturalWidth: { default: null },
      naturalHeight: { default: null },
    };
  },
}).configure({ inline: false, allowBase64: false });
