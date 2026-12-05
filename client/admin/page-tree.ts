/**
 * Drag and drop for the admin page tree, plus Alt+arrow keyboard shortcuts.
 *
 * Without this script the tree still works: each row has plain forms for
 * up/down/indent/outdent. Keyboard shortcuts simply press those buttons.
 * A drop sends one move request; the page then reloads, so the server's
 * view of the tree (with any renamed slugs) is always what's shown.
 */

type Zone = 'before' | 'after' | 'inside';

const KEYS: Record<string, string> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowRight: 'indent',
  ArrowLeft: 'outdent',
};

const DROP_CLASSES = ['before', 'after', 'inside'].map((zone) => `page-tree__row--drop-${zone}`);

function init(root: HTMLElement): void {
  const moveUrl = root.dataset.moveUrl ?? '';
  const csrf = root.dataset.csrf ?? '';
  let dragged: HTMLElement | null = null;
  let target: { row: HTMLElement; zone: Zone } | null = null;

  const itemOf = (node: EventTarget | null): HTMLElement | null =>
    node instanceof Element ? node.closest<HTMLElement>('.page-tree__item') : null;

  const clearTarget = (): void => {
    target?.row.classList.remove(...DROP_CLASSES);
    target = null;
  };

  /** Siblings of `item` in its list, leaving out the page being dragged. */
  const siblingsOf = (list: Element): HTMLElement[] =>
    [...list.children].filter(
      (child): child is HTMLElement => child instanceof HTMLElement && child !== dragged,
    );

  root.addEventListener('dragstart', (event) => {
    dragged = itemOf(event.target);
    if (!dragged || !event.dataTransfer) return;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', dragged.dataset.pageId ?? '');
    dragged.classList.add('page-tree__item--dragging');
  });

  root.addEventListener('dragend', () => {
    dragged?.classList.remove('page-tree__item--dragging');
    dragged = null;
    clearTarget();
  });

  root.addEventListener('dragover', (event) => {
    const item = itemOf(event.target);
    const row = item?.querySelector<HTMLElement>(':scope > .page-tree__row');
    // A page can't be dropped on itself or inside its own children.
    if (!dragged || !item || !row || dragged.contains(item)) return;
    event.preventDefault();
    const rect = row.getBoundingClientRect();
    const y = (event.clientY - rect.top) / rect.height;
    const zone: Zone = y < 0.25 ? 'before' : y > 0.75 ? 'after' : 'inside';
    if (target?.row === row && target.zone === zone) return;
    clearTarget();
    target = { row, zone };
    row.classList.add(`page-tree__row--drop-${zone}`);
  });

  root.addEventListener('drop', (event) => {
    event.preventDefault();
    const item = target && itemOf(target.row);
    const list = item?.parentElement;
    if (!dragged || !target || !item || !list) return;

    let parentId: number | null;
    let position: number;
    if (target.zone === 'inside') {
      parentId = Number(item.dataset.pageId);
      const childList = item.querySelector(':scope > .page-tree__list');
      position = childList ? siblingsOf(childList).length : 0;
    } else {
      parentId = list.dataset.parentId ? Number(list.dataset.parentId) : null;
      position = siblingsOf(list).indexOf(item) + (target.zone === 'after' ? 1 : 0);
    }
    const id = Number(dragged.dataset.pageId);
    clearTarget();
    void move({ id, parentId, position });
  });

  const move = async (body: { id: number; parentId: number | null; position: number }) => {
    try {
      const response = await fetch(moveUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json',
          'x-csrf-token': csrf,
        },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as {
          error?: { message?: string };
        } | null;
        if (data?.error?.message) window.alert(data.error.message);
      }
    } finally {
      window.location.hash = `page-${body.id}`;
      window.location.reload();
    }
  };

  root.addEventListener('keydown', (event) => {
    const direction = KEYS[event.key];
    if (!event.altKey || !direction) return;
    const row = itemOf(event.target)?.querySelector(':scope > .page-tree__row');
    const button = row?.querySelector<HTMLButtonElement>(`button[data-nudge="${direction}"]`);
    if (!button) return;
    event.preventDefault();
    button.click();
  });

  // After a move the page reloads at #page-<id>: put focus back on that page.
  const focused = window.location.hash.startsWith('#page-')
    ? document.getElementById(window.location.hash.slice(1))
    : null;
  focused?.querySelector<HTMLElement>('.page-tree__title')?.focus();
}

const root = document.querySelector<HTMLElement>('.page-tree');
if (root) init(root);
