/**
 * Live preview for the "Look" step: as the accent colour or theme changes,
 * the preview box updates, using the same colour rules as the server
 * (src/shared/color.ts), so what you see is what you get.
 */
import { accentFor } from '../../src/shared/color.js';

const form = document.querySelector<HTMLFormElement>('[data-look-form]');
const preview = document.querySelector<HTMLElement>('[data-preview]');
const adjustedNote = document.querySelector<HTMLElement>('[data-adjusted]');

function pickedAccent(data: FormData): string | undefined {
  const accent = data.get('accent');
  const custom = data.get('customAccent');
  const value = accent === 'custom' ? custom : accent;
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value : undefined;
}

function update(): void {
  if (!form || !preview) return;
  const data = new FormData(form);
  const theme = data.get('theme');
  // "system" previews whatever the device uses right now.
  preview.style.colorScheme = theme === 'light' || theme === 'dark' ? theme : 'light dark';

  const picked = pickedAccent(data);
  if (!picked) return;
  const accent = accentFor(picked);
  preview.style.setProperty('--c-accent', `light-dark(${accent.light}, ${accent.dark})`);
  preview.style.setProperty(
    '--c-accent-contrast',
    `light-dark(${accent.lightContrast}, ${accent.darkContrast})`,
  );
  if (adjustedNote) adjustedNote.hidden = !accent.adjusted;
}

if (form) {
  form.addEventListener('input', update);
  form.addEventListener('change', update);
  // Choosing a custom colour also selects the "Custom" option.
  form.querySelector('input[type="color"]')?.addEventListener('input', () => {
    const custom = form.querySelector<HTMLInputElement>('input[name="accent"][value="custom"]');
    if (custom) custom.checked = true;
  });
  update();
}
