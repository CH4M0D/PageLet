/**
 * The theme button: every click switches between light and dark, so a click
 * always changes what you see. The choice is remembered in this browser and
 * applied on load by theme-init.ts.
 *
 * When the chosen theme matches the device's own setting, we remember
 * "same as device" instead, so the site follows the device again if it later
 * changes (for example a phone that turns dark at night). Until a reader
 * clicks, the site default from the admin applies.
 */
import type { Labels } from './labels.js';

type Theme = 'light' | 'dark';

const THEME_KEY = 'pagelet-theme';
const darkDevice = matchMedia('(prefers-color-scheme: dark)');

const deviceTheme = (): Theme => (darkDevice.matches ? 'dark' : 'light');

/** The theme on screen right now. */
function shownTheme(): Theme {
  const forced = document.documentElement.dataset.theme;
  return forced === 'light' || forced === 'dark' ? forced : deviceTheme();
}

export function initTheme(labels: Labels): void {
  const button = document.querySelector<HTMLButtonElement>('[data-theme-toggle]');
  if (!button) return;
  const label = button.querySelector<HTMLElement>('[data-theme-label]');

  /** The button names what it will do: "Switch to dark theme". */
  const refresh = (): void => {
    const text = shownTheme() === 'dark' ? labels.themeToLight : labels.themeToDark;
    if (label) label.textContent = text;
    button.title = text;
  };

  button.addEventListener('click', () => {
    const next: Theme = shownTheme() === 'dark' ? 'light' : 'dark';
    const root = document.documentElement;
    const followDevice = next === deviceTheme();
    if (followDevice) delete root.dataset.theme;
    else root.dataset.theme = next;
    try {
      localStorage.setItem(THEME_KEY, followDevice ? 'system' : next);
    } catch {
      // Not saved, but still applied for this page.
    }
    refresh();
  });

  // The device switched between light and dark while the page is open.
  darkDevice.addEventListener('change', refresh);

  refresh();
  button.hidden = false;
}
