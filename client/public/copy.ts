/**
 * Copy buttons on code blocks, and heading anchors (#) that copy a link to
 * their section as well as jumping to it.
 */
import { copyText, type Labels, toast } from './labels.js';

export function initCopy(labels: Labels): void {
  for (const figure of document.querySelectorAll<HTMLElement>('.content .code')) {
    const header = figure.querySelector('.code__header');
    const code = figure.querySelector('code');
    if (!header || !code) continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'code__copy';
    button.textContent = labels.copy;
    button.setAttribute('aria-label', labels.copyLabel);
    button.addEventListener('click', () => {
      void copyText(code.textContent).then((ok) => {
        if (ok) toast(labels.copied);
      });
    });
    header.append(button);
  }

  document.addEventListener('click', (event) => {
    const anchor =
      event.target instanceof Element ? event.target.closest('.content .anchor') : null;
    if (!(anchor instanceof HTMLAnchorElement)) return;
    // The browser still jumps to the heading; we also copy its address.
    void copyText(anchor.href).then((ok) => {
      if (ok) toast(labels.linkCopied);
    });
  });
}
