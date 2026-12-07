/**
 * The page tree as a slide-in drawer on narrow screens. Esc, the close
 * button or a tap outside closes it. While it is open the rest of the page
 * is inert, so keyboard focus stays inside.
 */
export function initDrawer(): void {
  const drawer = document.querySelector<HTMLElement>('[data-drawer]');
  const openButton = document.querySelector<HTMLButtonElement>('[data-drawer-open]');
  const closeButton = document.querySelector<HTMLButtonElement>('[data-drawer-close]');
  const backdrop = document.querySelector<HTMLElement>('[data-drawer-backdrop]');
  if (!drawer || !openButton || !closeButton || !backdrop) return;

  const outside = (): HTMLElement[] => [
    ...document.querySelectorAll<HTMLElement>('.site-header, .site-main, .rail, .site-footer'),
  ];

  const setOpen = (open: boolean): void => {
    drawer.classList.toggle('sidebar--open', open);
    backdrop.hidden = !open;
    openButton.setAttribute('aria-expanded', String(open));
    for (const element of outside()) element.inert = open;
    document.body.style.overflow = open ? 'hidden' : '';
    if (open) closeButton.focus();
    else openButton.focus();
  };

  openButton.addEventListener('click', () => {
    setOpen(true);
  });
  closeButton.addEventListener('click', () => {
    setOpen(false);
  });
  backdrop.addEventListener('click', () => {
    setOpen(false);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && drawer.classList.contains('sidebar--open')) setOpen(false);
  });
  // Rotating a tablet to landscape shows the tree in place: drop the drawer state.
  matchMedia('(min-width: 900px)').addEventListener('change', (event) => {
    if (event.matches && drawer.classList.contains('sidebar--open')) setOpen(false);
  });

  openButton.hidden = false;
  closeButton.hidden = false;
}
