/**
 * The formatting toolbar that appears above selected text: bold, italic,
 * strikethrough, inline code, highlight and link. Keyboard shortcuts work
 * too (Ctrl+B, Ctrl+I, Ctrl+Shift+S, Ctrl+E, Ctrl+Shift+H, Ctrl+K for links).
 */
import type { Editor } from '@tiptap/core';

type Label = (key: string) => string;

interface MarkButton {
  mark: string;
  key: string;
  text: string;
  toggle: (editor: Editor) => boolean;
}

const MARKS: MarkButton[] = [
  {
    mark: 'bold',
    key: 'toolbar.bold',
    text: 'B',
    toggle: (e) => e.chain().focus().toggleBold().run(),
  },
  {
    mark: 'italic',
    key: 'toolbar.italic',
    text: 'I',
    toggle: (e) => e.chain().focus().toggleItalic().run(),
  },
  {
    mark: 'strike',
    key: 'toolbar.strike',
    text: 'S',
    toggle: (e) => e.chain().focus().toggleStrike().run(),
  },
  {
    mark: 'code',
    key: 'toolbar.code',
    text: '</>',
    toggle: (e) => e.chain().focus().toggleCode().run(),
  },
  {
    mark: 'highlight',
    key: 'toolbar.highlight',
    text: '▆',
    toggle: (e) => e.chain().focus().toggleHighlight().run(),
  },
];

/** The same rule as the renderer's URL allow-list (src/content/urls.ts). */
export const isAllowedLink = (url: string): boolean =>
  /^(https?:\/\/\S+|mailto:\S+|\/(?!\/)\S*|#\S*|\.\.?\/\S*)$/i.test(url.trim());

export function createFormatBar(label: Label) {
  const element = document.createElement('div');
  element.className = 'format-bar';
  element.setAttribute('role', 'toolbar');
  element.setAttribute('aria-label', label('toolbar.label'));

  const buttons = new Map<string, HTMLButtonElement>();
  const makeButton = (text: string, name: string): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'format-bar__button';
    button.textContent = text;
    button.title = name;
    button.setAttribute('aria-label', name);
    // Keeps the text selection while clicking.
    button.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });
    return button;
  };

  for (const item of MARKS) {
    const button = makeButton(item.text, label(item.key));
    button.classList.add(`format-bar__button--${item.mark}`);
    buttons.set(item.mark, button);
    element.append(button);
  }
  const linkButton = makeButton('🔗', label('toolbar.link'));
  element.append(linkButton);

  // The link editor replaces the buttons while it's open.
  const linkForm = document.createElement('form');
  linkForm.className = 'format-bar__link';
  linkForm.hidden = true;
  const linkInput = document.createElement('input');
  linkInput.className = 'input';
  linkInput.type = 'text';
  linkInput.placeholder = label('toolbar.linkPlaceholder');
  linkInput.setAttribute('aria-label', label('toolbar.link'));
  const apply = document.createElement('button');
  apply.type = 'submit';
  apply.className = 'button button--small button--primary';
  apply.textContent = label('toolbar.linkApply');
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'button button--small';
  remove.textContent = label('toolbar.linkRemove');
  const error = document.createElement('p');
  error.className = 'format-bar__error';
  error.hidden = true;
  linkForm.append(linkInput, apply, remove, error);
  element.append(linkForm);

  const showButtons = (show: boolean): void => {
    for (const button of [...buttons.values(), linkButton]) button.hidden = !show;
    linkForm.hidden = show;
  };

  function attach(editor: Editor): void {
    for (const item of MARKS) {
      buttons.get(item.mark)?.addEventListener('click', () => item.toggle(editor));
    }

    const openLink = (): void => {
      linkInput.value = String(editor.getAttributes('link').href ?? '');
      error.hidden = true;
      showButtons(false);
      linkInput.focus();
    };
    const closeLink = (): void => {
      showButtons(true);
      editor.commands.focus();
    };
    linkButton.addEventListener('click', openLink);
    linkForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const href = linkInput.value.trim();
      if (href === '') {
        editor.chain().focus().extendMarkRange('link').unsetLink().run();
      } else if (!isAllowedLink(href)) {
        error.textContent = label('toolbar.linkInvalid');
        error.hidden = false;
        return;
      } else {
        editor.chain().focus().extendMarkRange('link').setLink({ href }).run();
      }
      closeLink();
    });
    remove.addEventListener('click', () => {
      editor.chain().focus().extendMarkRange('link').unsetLink().run();
      closeLink();
    });
    linkInput.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeLink();
      }
    });

    const refresh = (): void => {
      for (const [mark, button] of buttons) {
        button.setAttribute('aria-pressed', String(editor.isActive(mark)));
      }
      linkButton.setAttribute('aria-pressed', String(editor.isActive('link')));
    };
    editor.on('selectionUpdate', refresh);
    editor.on('transaction', refresh);
    // Ctrl+K opens the link editor for the selection.
    editor.view.dom.addEventListener('keydown', (event) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        event.key.toLowerCase() === 'k' &&
        !editor.state.selection.empty
      ) {
        event.preventDefault();
        openLink();
      }
    });
    editor.on('blur', ({ event }) => {
      // Closing the link editor when focus leaves the toolbar entirely.
      if (!element.contains(event.relatedTarget as Node | null)) showButtons(true);
    });
  }

  return { element, attach };
}
