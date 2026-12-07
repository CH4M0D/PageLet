/**
 * The Ctrl+K (⌘K on a Mac) search box. Without JavaScript the header link
 * simply opens the /search page; with it, results appear as you type.
 *
 * Keyboard: ↑ ↓ move through results, Enter opens the selected one (or the
 * full results page when none is selected), Esc closes.
 */
import { format, type Labels } from './labels.js';

interface Result {
  id: number;
  title: string;
  href: string;
  spaceTitle: string;
  /** Escaped by the server; only <mark> tags are HTML. */
  snippetHtml: string;
}

const DEBOUNCE_MS = 120;

export function initSearch(labels: Labels): void {
  const dialog = document.querySelector<HTMLDialogElement>('[data-search-dialog]');
  const input = dialog?.querySelector<HTMLInputElement>('[data-search-input]');
  const list = dialog?.querySelector<HTMLElement>('[data-search-results]');
  const status = dialog?.querySelector<HTMLElement>('[data-search-status]');
  const close = dialog?.querySelector<HTMLButtonElement>('[data-search-close]');
  if (!dialog || !input || !list || !status || !close) return;

  let options: HTMLAnchorElement[] = [];
  let selected = -1;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pending: AbortController | undefined;

  const select = (index: number): void => {
    options[selected]?.setAttribute('aria-selected', 'false');
    selected = index;
    const option = options[selected];
    if (option) {
      option.setAttribute('aria-selected', 'true');
      option.scrollIntoView({ block: 'nearest' });
      input.setAttribute('aria-activedescendant', option.id);
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  };

  const render = (query: string, results: Result[]): void => {
    list.replaceChildren();
    options = results.map((result, index) => {
      const item = document.createElement('li');
      item.setAttribute('role', 'presentation');
      const option = document.createElement('a');
      option.className = 'search-option';
      option.id = `search-option-${String(index)}`;
      option.href = result.href;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.tabIndex = -1;
      const title = document.createElement('span');
      title.className = 'search-option__title';
      title.textContent = result.title;
      const space = document.createElement('span');
      space.className = 'search-option__space';
      space.textContent = format(labels.inSpace, { space: result.spaceTitle });
      const snippet = document.createElement('span');
      snippet.className = 'search-option__snippet';
      snippet.innerHTML = result.snippetHtml;
      option.append(title, space, snippet);
      option.addEventListener('mousemove', () => {
        if (selected !== index) select(index);
      });
      item.append(option);
      list.append(item);
      return option;
    });
    selected = -1;
    input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-expanded', String(options.length > 0));
    status.textContent = query && results.length === 0 ? format(labels.noResults, { query }) : '';
    if (options.length > 0) select(0);
  };

  const run = async (query: string): Promise<void> => {
    pending?.abort();
    if (!query) {
      render('', []);
      return;
    }
    const controller = new AbortController();
    pending = controller;
    try {
      const response = await fetch(`/api/search?q=${encodeURIComponent(query)}`, {
        headers: { accept: 'application/json' },
        signal: controller.signal,
      });
      if (!response.ok) return;
      const body = (await response.json()) as { results: Result[] };
      if (pending === controller) render(query, body.results);
    } catch {
      // Aborted by a newer query, or offline: Enter still opens the results page.
    }
  };

  const open = (): void => {
    if (dialog.open) return;
    dialog.showModal();
    input.focus();
    input.select();
    if (input.value.trim()) void run(input.value.trim());
  };

  input.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => void run(input.value.trim()), DEBOUNCE_MS);
  });

  input.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      // A search field would only clear itself on the first Esc; close at once.
      event.preventDefault();
      dialog.close();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (options.length === 0) return;
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      select((selected + step + options.length) % options.length);
    } else if (event.key === 'Enter') {
      const option = options[selected];
      if (option) {
        event.preventDefault();
        window.location.assign(option.href);
      }
      // Otherwise the form submits to the full results page.
    }
  });

  close.addEventListener('click', () => {
    dialog.close();
  });
  // A click on the dimmed backdrop lands on the dialog element itself.
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });

  for (const trigger of document.querySelectorAll<HTMLAnchorElement>('[data-search-open]')) {
    trigger.addEventListener('click', (event) => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
      open();
    });
  }

  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      open();
    }
  });

  const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
  for (const key of document.querySelectorAll<HTMLElement>('[data-search-key]')) {
    key.textContent = isMac ? '⌘ K' : 'Ctrl K';
    key.hidden = false;
  }
}
