/** Translated strings the layout puts on <body data-labels>, plus the shared toast. */
export interface Labels {
  copy: string;
  copyLabel: string;
  copied: string;
  linkCopied: string;
  themeSystem: string;
  themeLight: string;
  themeDark: string;
  noResults: string;
  inSpace: string;
}

const FALLBACK: Labels = {
  copy: 'Copy',
  copyLabel: 'Copy code',
  copied: 'Copied',
  linkCopied: 'Link copied',
  themeSystem: 'Theme: same as device',
  themeLight: 'Theme: light',
  themeDark: 'Theme: dark',
  noResults: 'Nothing found for “{query}”.',
  inSpace: 'in {space}',
};

export function readLabels(): Labels {
  try {
    const parsed = JSON.parse(document.body.dataset.labels ?? '{}') as Partial<Labels>;
    return { ...FALLBACK, ...parsed };
  } catch {
    return FALLBACK;
  }
}

/** Fills `{name}` placeholders. */
export function format(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) => values[name] ?? match);
}

const TOAST_MS = 2000;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

/** Shows a short message at the bottom of the screen, read out by screen readers. */
export function toast(message: string): void {
  const element = document.querySelector<HTMLElement>('[data-toast]');
  if (!element) return;
  element.textContent = message;
  element.classList.add('toast--shown');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    element.classList.remove('toast--shown');
  }, TOAST_MS);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
