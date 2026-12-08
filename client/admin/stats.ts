/**
 * The Statistics screen and the dashboard's tiles:
 *  - "Right now" numbers refresh every 15 seconds while the tab is visible.
 *  - Chart columns and map countries show a tooltip on hover and on keyboard
 *    focus. The same numbers are in the tables, so nothing depends on this.
 */
interface LiveData {
  visitorsNumber: string;
  visitorsText: string;
  todayText: string;
  pages: { path: string; title: string; count: string }[];
}

const REFRESH_MS = 15_000;

function initLive(): void {
  const box = document.querySelector<HTMLElement>('[data-stats-live]');
  const url = box?.dataset.statsLive;
  if (!box || !url) return;
  const count = box.querySelector('[data-live-count]');
  const number = box.querySelector('[data-live-number]');
  const today = box.querySelector('[data-live-today]');
  const pages = box.querySelector('[data-live-pages]');
  const none = box.querySelector<HTMLElement>('[data-live-none]');

  const render = (data: LiveData): void => {
    if (count) count.textContent = data.visitorsText;
    if (number) number.textContent = data.visitorsNumber;
    if (today) today.textContent = data.todayText;
    if (pages) {
      pages.replaceChildren(
        ...data.pages.map((page) => {
          const item = document.createElement('li');
          const link = document.createElement('a');
          link.href = page.path;
          link.textContent = page.title;
          const number = document.createElement('span');
          number.className = 'muted';
          number.textContent = page.count;
          item.append(link, ' ', number);
          return item;
        }),
      );
    }
    if (none) none.hidden = data.pages.length > 0;
  };

  const refresh = async (): Promise<void> => {
    if (document.hidden) return;
    try {
      const response = await fetch(url, {
        headers: { accept: 'application/json' },
        cache: 'no-store',
      });
      if (response.ok) render((await response.json()) as LiveData);
    } catch {
      // Offline for a moment: the old numbers stay until the next try.
    }
  };

  window.setInterval(() => void refresh(), REFRESH_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void refresh();
  });
}

function initTooltips(): void {
  const figures = document.querySelectorAll<HTMLElement>('[data-chart]');
  if (figures.length === 0) return;
  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  tip.setAttribute('role', 'presentation');
  tip.hidden = true;
  const value = document.createElement('strong');
  const label = document.createElement('span');
  tip.append(value, label);
  document.body.append(tip);

  const show = (target: Element, x: number, y: number): void => {
    if (!(target instanceof SVGElement) || target.dataset.tipValue === undefined) return;
    value.textContent = target.dataset.tipValue;
    label.textContent = target.dataset.tipLabel ?? '';
    tip.hidden = false;
    const width = tip.offsetWidth;
    const left = Math.min(Math.max(8, x - width / 2), window.innerWidth - width - 8);
    tip.style.left = `${String(left + window.scrollX)}px`;
    tip.style.top = `${String(y + window.scrollY - tip.offsetHeight - 12)}px`;
  };
  const hide = (): void => {
    tip.hidden = true;
  };

  for (const figure of figures) {
    figure.addEventListener('pointermove', (event) => {
      const target = (event.target as Element).closest('[data-tip-value]');
      if (target) show(target, event.clientX, event.clientY);
      else hide();
    });
    figure.addEventListener('pointerleave', hide);
    figure.addEventListener('focusin', (event) => {
      const target = (event.target as Element).closest('[data-tip-value]');
      if (!target) return;
      const box = target.getBoundingClientRect();
      show(target, box.left + box.width / 2, box.top);
    });
    figure.addEventListener('focusout', hide);
  }
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') hide();
  });
}

export function initStats(): void {
  initLive();
  initTooltips();
}
