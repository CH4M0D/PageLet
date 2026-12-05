/**
 * Small enhancements loaded on every admin, sign-in and setup page.
 * Every page works without this script; it only adds conveniences.
 */

/** Adds a Show/Hide button to password fields, so people can check what they typed. */
function enhancePasswordFields(): void {
  const showLabel = document.body.dataset.labelShow ?? 'Show';
  const hideLabel = document.body.dataset.labelHide ?? 'Hide';

  for (const input of document.querySelectorAll<HTMLInputElement>('input[data-reveal]')) {
    const wrapper = document.createElement('div');
    wrapper.className = 'password';
    input.replaceWith(wrapper);
    wrapper.append(input);

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'password__toggle';
    toggle.textContent = showLabel;
    toggle.setAttribute('aria-pressed', 'false');
    toggle.setAttribute('aria-controls', input.id);
    toggle.addEventListener('click', () => {
      const reveal = input.type === 'password';
      input.type = reveal ? 'text' : 'password';
      toggle.textContent = reveal ? hideLabel : showLabel;
      toggle.setAttribute('aria-pressed', String(reveal));
    });
    wrapper.append(toggle);
  }
}

/** Closes open <details> menus on Escape or a click elsewhere. */
function enhanceMenus(): void {
  const menus = [...document.querySelectorAll<HTMLDetailsElement>('details.menu')];
  document.addEventListener('click', (event) => {
    for (const menu of menus) {
      if (menu.open && !menu.contains(event.target as Node)) menu.open = false;
    }
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    for (const menu of menus) {
      if (menu.open) {
        menu.open = false;
        menu.querySelector('summary')?.focus();
      }
    }
  });
}

enhancePasswordFields();
enhanceMenus();
