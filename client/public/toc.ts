/**
 * Scroll-spy for the table of contents and the margin thread beside it.
 *
 * The current section is the last heading that has scrolled above a line a
 * quarter of the way down the screen. Its link is marked aria-current and the
 * thread grows down to it, ending in a notch.
 */
const READING_LINE = 0.25;

export function initToc(): void {
  const toc = document.querySelector<HTMLElement>('[data-toc]');
  const thread = toc?.querySelector<HTMLElement>('[data-toc-thread]');
  if (!toc || !thread) return;

  const entries = [...toc.querySelectorAll<HTMLAnchorElement>('[data-toc-link]')].flatMap(
    (link) => {
      const heading = document.getElementById(link.dataset.tocLink ?? '');
      return heading ? [{ link, heading }] : [];
    },
  );
  if (entries.length === 0) return;

  let active: HTMLAnchorElement | undefined;
  let scheduled = false;

  const update = (): void => {
    scheduled = false;
    const line = window.innerHeight * READING_LINE;
    let next: HTMLAnchorElement | undefined;
    for (const { link, heading } of entries) {
      if (heading.getBoundingClientRect().top <= line) next = link;
      else break;
    }
    // At the very bottom the last sections may never reach the line.
    const atEnd = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
    if (atEnd) next = entries.at(-1)?.link;

    if (next === active) return;
    active?.removeAttribute('aria-current');
    active = next;
    if (!active) {
      thread.hidden = true;
      return;
    }
    active.setAttribute('aria-current', 'true');
    thread.hidden = false;
    const item = active.closest('li') ?? active;
    thread.style.setProperty('--thread-length', `${String(item.offsetTop + item.offsetHeight)}px`);
  };

  const schedule = (): void => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(update);
  };

  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  thread.hidden = true;
  update();
}
