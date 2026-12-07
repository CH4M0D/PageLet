/**
 * Live preview on the Appearance screen. While the form changes, its values
 * go to the server as this session's draft (nothing is saved), then the
 * preview frame reloads the public site drawn with that draft. Without
 * JavaScript the preview stays hidden and the form still saves.
 */
import { accentFor } from '../../src/shared/color.js';

const form = document.querySelector<HTMLFormElement>('[data-appearance-form]');
const panel = document.querySelector<HTMLElement>('[data-preview-panel]');
const frame = document.querySelector<HTMLIFrameElement>('[data-preview-frame]');
const status = document.querySelector<HTMLElement>('[data-preview-status]');
const note = document.querySelector<HTMLElement>('[data-preview-note]');
const adjustedNote = document.querySelector<HTMLElement>('[data-adjusted]');

const DELAY = 350;

let view: 'home' | 'page' = 'home';
let scheme: '' | 'light' | 'dark' = '';
let timer: number | undefined;
let sent = 0;

function values(): Record<string, string> {
  const data: Record<string, string> = {};
  if (!form) return data;
  for (const [key, value] of new FormData(form)) {
    if (typeof value === 'string' && key !== '_csrf') data[key] = value;
  }
  return data;
}

function csrfToken(): string {
  return form?.querySelector<HTMLInputElement>('input[name="_csrf"]')?.value ?? '';
}

function pickedAccent(data: Record<string, string>): string | undefined {
  const value = data.accent === 'custom' ? data.customAccent : data.accent;
  return value && /^#[0-9a-f]{6}$/i.test(value) ? value : undefined;
}

function showAdjusted(data: Record<string, string>): void {
  const picked = pickedAccent(data);
  if (adjustedNote && picked) adjustedNote.hidden = !accentFor(picked).adjusted;
}

function reload(): void {
  if (!frame) return;
  const params = new URLSearchParams({ view, scheme, n: String(Date.now()) });
  frame.src = `/admin/appearance/preview?${params.toString()}`;
}

async function send(): Promise<void> {
  const data = values();
  showAdjusted(data);
  const mine = ++sent;
  try {
    const response = await fetch('/admin/api/appearance/preview', {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'x-csrf-token': csrfToken(),
      },
      body: JSON.stringify(data),
      credentials: 'same-origin',
    });
    // A newer change is already on its way: let that one update the frame.
    if (mine !== sent) return;
    if (status) {
      status.textContent = response.ok
        ? (status.dataset.idle ?? '')
        : (status.dataset.invalid ?? '');
    }
    if (response.ok) reload();
  } catch {
    if (status && mine === sent) status.textContent = status.dataset.offline ?? '';
  }
}

function changed(): void {
  if (note) note.hidden = false;
  window.clearTimeout(timer);
  timer = window.setTimeout(() => void send(), DELAY);
}

function pressed(group: string, value: string): void {
  for (const button of document.querySelectorAll<HTMLButtonElement>(`[${group}]`)) {
    button.setAttribute('aria-pressed', String(button.getAttribute(group) === value));
  }
}

if (form && panel && frame) {
  panel.hidden = false;
  if (status) status.dataset.idle = status.textContent;

  form.addEventListener('input', changed);
  form.addEventListener('change', changed);
  // Picking a custom colour also selects the "Custom" option.
  form.querySelector('input[type="color"]')?.addEventListener('input', () => {
    const custom = form.querySelector<HTMLInputElement>('input[name="accent"][value="custom"]');
    if (custom) custom.checked = true;
  });

  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-preview-view]')) {
    button.addEventListener('click', () => {
      view = button.dataset.previewView === 'page' ? 'page' : 'home';
      pressed('data-preview-view', view);
      reload();
    });
  }
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-preview-scheme]')) {
    button.addEventListener('click', () => {
      const value = button.dataset.previewScheme === 'dark' ? 'dark' : 'light';
      // A second click goes back to the site's own default.
      scheme = scheme === value ? '' : value;
      pressed('data-preview-scheme', scheme);
      reload();
    });
  }

  void send();
}
