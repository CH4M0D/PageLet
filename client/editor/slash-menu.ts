/**
 * The "/" menu: type "/" (at the start of a line or after a space), then a
 * few letters to filter; ↑↓ to choose, Enter to insert, Escape to close.
 *
 * Focus stays in the editor while the menu is open, as in other editors.
 * Screen readers follow the highlighted item through aria-activedescendant
 * on the editor.
 */
import { Extension, type Editor, type Range } from '@tiptap/core';
import { Suggestion, type SuggestionProps } from '@tiptap/suggestion';
import { filterBlocks, type BlockItem } from './blocks.js';

const MENU_ID = 'slash-menu';

/** Removes the typed "/query", then applies the block. */
function choose(editor: Editor, range: Range, item: BlockItem): void {
  editor.chain().focus().deleteRange(range).run();
  item.run(editor);
}

function createMenu(blocks: BlockItem[], noResults: string) {
  const root = document.createElement('div');
  root.className = 'slash-menu';
  root.id = MENU_ID;
  root.setAttribute('role', 'listbox');
  let items: BlockItem[] = [];
  let active = 0;
  let props: SuggestionProps<BlockItem> | null = null;

  const editorDom = (): HTMLElement | undefined => props?.editor.view.dom;

  const render = (): void => {
    root.replaceChildren();
    if (items.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'slash-menu__empty';
      empty.textContent = noResults;
      root.append(empty);
      editorDom()?.removeAttribute('aria-activedescendant');
      return;
    }
    items.forEach((item, index) => {
      const option = document.createElement('div');
      option.className = 'slash-menu__item';
      option.id = `${MENU_ID}-${item.id}`;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', String(index === active));
      const icon = document.createElement('span');
      icon.className = 'slash-menu__icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = item.icon;
      option.append(icon, item.label);
      // mousedown, not click: keeps focus (and the selection) in the editor.
      option.addEventListener('mousedown', (event) => {
        event.preventDefault();
        props?.command(item);
      });
      root.append(option);
      if (index === active) {
        option.scrollIntoView({ block: 'nearest' });
        editorDom()?.setAttribute('aria-activedescendant', option.id);
      }
    });
  };

  const place = (): void => {
    const rect = props?.clientRect?.();
    if (!rect) return;
    const below = rect.bottom + 6;
    const fitsBelow = below + root.offsetHeight < window.innerHeight;
    root.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - root.offsetWidth - 8))}px`;
    root.style.top = `${fitsBelow ? below : Math.max(8, rect.top - root.offsetHeight - 6)}px`;
  };

  return {
    onStart(next: SuggestionProps<BlockItem>) {
      props = next;
      items = next.items;
      active = 0;
      document.body.append(root);
      const dom = editorDom();
      dom?.setAttribute('aria-controls', MENU_ID);
      dom?.setAttribute('aria-expanded', 'true');
      render();
      place();
    },
    onUpdate(next: SuggestionProps<BlockItem>) {
      props = next;
      items = next.items;
      active = Math.min(active, Math.max(0, items.length - 1));
      render();
      place();
    },
    onKeyDown({ event, range }: { event: KeyboardEvent; range: Range }): boolean {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        if (items.length === 0) return true;
        const step = event.key === 'ArrowDown' ? 1 : -1;
        active = (active + step + items.length) % items.length;
        render();
        return true;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        if (!props) return false;
        // The list updates a moment after each keystroke, so a quick typist
        // can press Enter before it catches up. Choose from what is typed now.
        const { editor } = props;
        const query = editor.state.doc.textBetween(range.from + 1, range.to);
        const current = filterBlocks(blocks, query);
        const shown = items[active];
        const item = shown && current.includes(shown) ? shown : current[0];
        if (!item) return false;
        choose(editor, range, item);
        return true;
      }
      return false; // Escape is handled by the suggestion plugin itself.
    },
    onExit() {
      const dom = editorDom();
      dom?.removeAttribute('aria-controls');
      dom?.removeAttribute('aria-activedescendant');
      dom?.setAttribute('aria-expanded', 'false');
      root.remove();
      props = null;
    },
  };
}

export function slashMenu(blocks: BlockItem[], noResults: string) {
  return Extension.create({
    name: 'slashMenu',
    addProseMirrorPlugins() {
      return [
        Suggestion<BlockItem>({
          editor: this.editor,
          char: '/',
          items: ({ query }) => filterBlocks(blocks, query),
          command: ({
            editor,
            range,
            props: item,
          }: {
            editor: Editor;
            range: Range;
            props: BlockItem;
          }) => {
            choose(editor, range, item);
          },
          render: () => createMenu(blocks, noResults),
        }),
      ];
    },
  });
}
