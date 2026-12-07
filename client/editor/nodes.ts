/**
 * Editor blocks that Tiptap doesn't ship, or ships without the attributes
 * our renderer reads (src/content/blocks/). Node names and attribute names
 * here must match the renderer exactly, or content won't publish as typed.
 */
import { mergeAttributes, Node } from '@tiptap/core';
import {
  CodeBlock,
  type CodeBlockOptions as CodeBlockBaseOptions,
} from '@tiptap/extension-code-block';
import { Image } from '@tiptap/extension-image';
import { Plugin, type Transaction } from '@tiptap/pm/state';
import { codeLanguage } from '../../src/content/languages.js';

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

export interface CodeBlockOptions {
  /** Language id → name, as in the renderer's CODE_LANGUAGES. */
  languages: Record<string, string>;
  labels: { language: string; filename: string; filenamePlaceholder: string };
}

/**
 * Code block with a header, like the published one: a language picker and
 * an optional file name ("setup.sh"). The header is outside the editable
 * text, so its controls work like ordinary form fields.
 */
export const CodeBlockWithFilename = CodeBlock.extend<CodeBlockOptions & CodeBlockBaseOptions>({
  addOptions() {
    return {
      ...(this.parent?.() as CodeBlockBaseOptions),
      languages: {},
      labels: { language: 'Language', filename: 'File name', filenamePlaceholder: '' },
    };
  },

  // Code blocks can arrive with any language name: VS Code's ("shellscript"),
  // a web page's ("language-py"), a typed fence ("```ts"). Each one becomes
  // one of ours as soon as it lands, so the picker, the colours and the
  // published page all agree.
  addProseMirrorPlugins() {
    return [
      ...(this.parent?.() ?? []),
      new Plugin({
        appendTransaction: (transactions, _old, state) => {
          if (!transactions.some((tr) => tr.docChanged)) return null;
          let tr: Transaction | null = null;
          state.doc.descendants((node, pos) => {
            if (node.type.name !== this.name) return true;
            const language = codeLanguage(node.attrs.language);
            if (language !== node.attrs.language) {
              tr ??= state.tr;
              tr.setNodeMarkup(pos, undefined, { ...node.attrs, language });
            }
            return false;
          });
          return tr;
        },
      }),
    ];
  },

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

  addNodeView() {
    const { languages, labels } = this.options;
    return ({ node: initial, editor, getPos }) => {
      let node = initial;

      const setAttrs = (attrs: Record<string, string>): void => {
        const pos = getPos();
        if (typeof pos !== 'number') return;
        editor.view.dispatch(
          editor.view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs }),
        );
      };

      const dom = document.createElement('div');
      dom.className = 'code-block';

      const header = document.createElement('div');
      header.className = 'code-block__header';
      header.contentEditable = 'false';

      const language = document.createElement('select');
      language.className = 'code-block__language';
      language.setAttribute('aria-label', labels.language);
      for (const [value, name] of Object.entries(languages)) language.add(new Option(name, value));
      language.addEventListener('change', () => {
        setAttrs({ language: language.value });
        editor.commands.focus();
      });

      const filename = document.createElement('input');
      filename.type = 'text';
      filename.className = 'code-block__filename';
      filename.maxLength = 200;
      filename.placeholder = labels.filenamePlaceholder;
      filename.setAttribute('aria-label', labels.filename);
      filename.addEventListener('input', () => {
        setAttrs({ filename: filename.value });
      });
      // Enter or Escape goes back to the code.
      filename.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        event.preventDefault();
        const pos = getPos();
        if (typeof pos === 'number')
          editor
            .chain()
            .focus(pos + 1)
            .run();
      });

      header.append(filename, language);

      const pre = document.createElement('pre');
      const code = document.createElement('code');
      pre.append(code);
      dom.append(header, pre);

      const show = (): void => {
        language.value = codeLanguage(node.attrs.language);
        if (document.activeElement !== filename) filename.value = String(node.attrs.filename ?? '');
        code.className = `language-${language.value}`;
      };
      show();

      return {
        dom,
        contentDOM: code,
        update(next) {
          if (next.type !== node.type) return false;
          node = next;
          show();
          return true;
        },
        // The header's fields handle their own typing and clicks.
        stopEvent: (event) =>
          event.target instanceof globalThis.Node && header.contains(event.target),
        ignoreMutation: (mutation) =>
          mutation.type !== 'selection' && header.contains(mutation.target),
      };
    };
  },
});

/**
 * Images, as a block with caption and width. They come from the media
 * library: the "/" menu's Image item, or an image dropped or pasted in.
 */
export const Figure = Image.extend({
  addAttributes() {
    const pixels = (value: string | null): number | null => {
      const n = Number(value);
      return Number.isInteger(n) && n > 0 ? n : null;
    };
    return {
      ...this.parent?.(),
      // Kept out of the <img> tag as data-*: "width" here is the layout
      // (normal / wide / full), not pixels.
      caption: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-caption') ?? '',
        renderHTML: (attrs) => ({ 'data-caption': String(attrs.caption ?? '') }),
      },
      width: {
        default: 'normal',
        parseHTML: (el) => el.getAttribute('data-width') ?? 'normal',
        renderHTML: (attrs) => ({ 'data-width': String(attrs.width ?? 'normal') }),
      },
      // The real size, as width/height, so the browser keeps the space.
      naturalWidth: {
        default: null,
        parseHTML: (el) => pixels(el.getAttribute('width')),
        renderHTML: (attrs) => (attrs.naturalWidth ? { width: String(attrs.naturalWidth) } : {}),
      },
      naturalHeight: {
        default: null,
        parseHTML: (el) => pixels(el.getAttribute('height')),
        renderHTML: (attrs) => (attrs.naturalHeight ? { height: String(attrs.naturalHeight) } : {}),
      },
    };
  },
}).configure({ inline: false, allowBase64: false });
