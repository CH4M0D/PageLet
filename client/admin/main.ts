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

/**
 * Dates and times arrive written in UTC (the server doesn't know the
 * reader's time zone); this rewrites them in the reader's own.
 */
function localTimes(): void {
  const format = new Intl.DateTimeFormat(document.documentElement.lang || undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  });
  for (const time of document.querySelectorAll<HTMLTimeElement>('time[data-local-time]')) {
    const ms = Date.parse(time.dateTime);
    if (!Number.isNaN(ms)) time.textContent = format.format(ms);
  }
}

/**
 * "Copy" buttons next to read-only fields (invite and reset links). Hidden
 * without JavaScript, where the field can still be selected and copied.
 */
function copyButtons(): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy-from]')) {
    const field = document.getElementById(button.dataset.copyFrom ?? '');
    if (!(field instanceof HTMLInputElement)) continue;
    button.hidden = false;
    const idle = button.textContent;
    button.addEventListener('click', () => {
      navigator.clipboard.writeText(field.value).then(
        () => {
          button.textContent = button.dataset.copiedLabel ?? idle;
          window.setTimeout(() => {
            button.textContent = idle;
          }, 2000);
        },
        () => {
          // No clipboard access (an old browser or a blocked permission): select it instead.
          field.select();
        },
      );
    });
  }
  for (const field of document.querySelectorAll<HTMLInputElement>('[data-select-on-focus]')) {
    field.addEventListener('focus', () => {
      field.select();
    });
  }
}

enhancePasswordFields();
enhanceMenus();
localTimes();
copyButtons();
