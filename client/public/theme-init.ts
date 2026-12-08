/**
 * Runs in <head> before anything is drawn, as a plain (non-module) script:
 * applies the reader's saved colour theme so the page never flashes the
 * wrong one, and marks the page as having JavaScript (`.js` on <html>) so
 * CSS can offer the drawer and margin thread only when they will work.
 *
 * No imports: this file must stay a single small script.
 */
// Wrapped in a function so a classic script leaves no globals behind.
(() => {
  const root = document.documentElement;
  root.classList.add('js');
  try {
    const saved = localStorage.getItem('pagelet-theme');
    if (saved === 'light' || saved === 'dark') root.dataset.theme = saved;
    else if (saved === 'system') delete root.dataset.theme;
  } catch {
    // Storage can be blocked (private mode, strict settings): keep the site default.
  }
})();
