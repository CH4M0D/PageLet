/**
 * The theme button: cycles same-as-device → light → dark and remembers the
 * choice in this browser. The site's default (chosen in the admin) applies
 * until a reader picks one. theme-init.ts applies the saved choice on load.
 */
import type { Labels } from './labels.js';

type Choice = 'system' | 'light' | 'dark';

const THEME_KEY = 'docsite-theme';
const NEXT: Record<Choice, Choice> = { system: 'light', light: 'dark', dark: 'system' };

const isChoice = (value: unknown): value is Choice =>
  value === 'system' || value === 'light' || value === 'dark';

function current(): Choice {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (isChoice(saved)) return saved;
  } catch {
    // Fall through to the site default.
  }
  const siteDefault = document.documentElement.dataset.siteTheme;
  return isChoice(siteDefault) ? siteDefault : 'system';
}

export function initTheme(labels: Labels): void {
  const button = document.querySelector<HTMLButtonElement>('[data-theme-toggle]');
  if (!button) return;
  const label = button.querySelector<HTMLElement>('[data-theme-label]');
  const text: Record<Choice, string> = {
    system: labels.themeSystem,
    light: labels.themeLight,
    dark: labels.themeDark,
  };

  const show = (choice: Choice): void => {
    if (label) label.textContent = text[choice];
    button.title = text[choice];
    button.dataset.themeChoice = choice;
  };

  button.addEventListener('click', () => {
    const choice = NEXT[current()];
    const root = document.documentElement;
    if (choice === 'system') delete root.dataset.theme;
    else root.dataset.theme = choice;
    try {
      localStorage.setItem(THEME_KEY, choice);
    } catch {
      // Not saved, but still applied for this page.
    }
    show(choice);
  });

  show(current());
  button.hidden = false;
}
