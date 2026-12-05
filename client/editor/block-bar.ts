/**
 * The bar above the editor. Always: "+ Add block", move up/down and delete
 * for the block around the cursor. Then settings for that kind of block:
 * code language and file name, callout type, table rows and columns, and
 * an image's alt text, caption and width.
 *
 * The bar is rebuilt only when the kind of block changes; otherwise it
 * just updates its values, so typing a file name never loses focus.
 */
import type { Editor } from '@tiptap/core';
import { CALLOUT_KINDS } from './nodes.js';

type Label = (key: string) => string;

function button(text: string, name: string, onClick: () => void, icon = false): HTMLButtonElement {
  const el = document.createElement('button');
  el.type = 'button';
  el.className = `button button--small${icon ? ' button--icon' : ''}`;
  el.textContent = text;
  el.title = name;
  el.setAttribute('aria-label', name);
  el.addEventListener('click', onClick);
  return el;
}

function field(name: string, control: HTMLInputElement | HTMLSelectElement): HTMLLabelElement {
  const wrapper = document.createElement('label');
  wrapper.className = 'blockbar__field';
  wrapper.append(name, control);
  return wrapper;
}

function select(options: [string, string][], onChange: (value: string) => void): HTMLSelectElement {
  const el = document.createElement('select');
  el.className = 'input input--small';
  for (const [value, text] of options) el.add(new Option(text, value));
  el.addEventListener('change', () => {
    onChange(el.value);
  });
  return el;
}

function input(maxLength: number, onInput: (value: string) => void): HTMLInputElement {
  const el = document.createElement('input');
  el.className = 'input input--small';
  el.type = 'text';
  el.maxLength = maxLength;
  el.addEventListener('input', () => {
    onInput(el.value);
  });
  return el;
}

/** The kind of block whose settings the bar shows, innermost first. */
const CONTEXTS = ['image', 'codeBlock', 'table', 'callout'] as const;
type Context = (typeof CONTEXTS)[number] | 'none';

export function attachBlockBar(
  bar: HTMLElement,
  editor: Editor,
  label: Label,
  languages: Record<string, string>,
): void {
  // Tiptap's focus() waits for the next frame; focusing now as well means
  // keys typed straight after a click land in the editor, not the button.
  const chain = () => {
    editor.view.focus();
    return editor.chain().focus();
  };
  const update = (type: string, attrs: Record<string, unknown>) => {
    editor.chain().updateAttributes(type, attrs).run();
  };

  const common = document.createElement('div');
  common.className = 'blockbar__group';
  common.append(
    button(`+ ${label('insert')}`, label('insert'), () => chain().startBlockMenu().run()),
    button('↑', label('block.moveUp'), () => chain().moveBlock('up').run(), true),
    button('↓', label('block.moveDown'), () => chain().moveBlock('down').run(), true),
    button('✕', label('block.delete'), () => chain().deleteBlock().run(), true),
  );
  const specific = document.createElement('div');
  specific.className = 'blockbar__group';
  bar.append(common, specific);
  bar.hidden = false;

  // Controls whose value follows the selected block.
  let sync: (() => void)[] = [];
  let shown: Context | undefined;

  const build = (context: Context): void => {
    specific.replaceChildren();
    sync = [];
    const bind = (control: HTMLInputElement | HTMLSelectElement, type: string, attr: string) => {
      sync.push(() => {
        if (document.activeElement !== control)
          control.value = String(editor.getAttributes(type)[attr] ?? '');
      });
    };

    if (context === 'codeBlock') {
      const language = select(Object.entries(languages), (value) => {
        update('codeBlock', { language: value });
      });
      const filename = input(200, (value) => {
        update('codeBlock', { filename: value });
      });
      bind(language, 'codeBlock', 'language');
      bind(filename, 'codeBlock', 'filename');
      specific.append(
        field(label('block.language'), language),
        field(label('block.filename'), filename),
      );
    } else if (context === 'callout') {
      const kinds = CALLOUT_KINDS.map((kind): [string, string] => [
        kind,
        label(`blocks.callout${kind.charAt(0).toUpperCase()}${kind.slice(1)}`),
      ]);
      const kind = select(kinds, (value) => {
        update('callout', { kind: value });
      });
      bind(kind, 'callout', 'kind');
      specific.append(field(label('block.kind'), kind));
    } else if (context === 'table') {
      specific.append(
        button(label('block.addRow'), label('block.addRow'), () => chain().addRowAfter().run()),
        button(label('block.addColumn'), label('block.addColumn'), () =>
          chain().addColumnAfter().run(),
        ),
        button(label('block.deleteRow'), label('block.deleteRow'), () => chain().deleteRow().run()),
        button(label('block.deleteColumn'), label('block.deleteColumn'), () =>
          chain().deleteColumn().run(),
        ),
      );
    } else if (context === 'image') {
      const alt = input(500, (value) => {
        update('image', { alt: value });
      });
      const caption = input(500, (value) => {
        update('image', { caption: value });
      });
      const width = select(
        [
          ['normal', label('block.widthNormal')],
          ['wide', label('block.widthWide')],
          ['full', label('block.widthFull')],
        ],
        (value) => {
          update('image', { width: value });
        },
      );
      bind(alt, 'image', 'alt');
      bind(caption, 'image', 'caption');
      bind(width, 'image', 'width');
      specific.append(
        field(label('block.alt'), alt),
        field(label('block.caption'), caption),
        field(label('block.width'), width),
      );
    }
    specific.hidden = specific.childElementCount === 0;
  };

  const refresh = (): void => {
    const context: Context = CONTEXTS.find((name) => editor.isActive(name)) ?? 'none';
    if (context !== shown) {
      build(context);
      shown = context;
    }
    for (const fn of sync) fn();
  };
  editor.on('selectionUpdate', refresh);
  editor.on('transaction', refresh);
  refresh();
}
