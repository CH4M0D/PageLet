/**
 * While an update from the System page runs, show each step as the server
 * reports it, and reload once it has finished. The site restarts near the
 * end, so failed requests are expected for a moment: keep asking.
 */
interface Progress {
  busy: boolean;
  text: string;
}

const POLL_MS = 3000;
const GIVE_UP_MS = 40 * 60_000;

export function followUpdate(): void {
  const box = document.querySelector<HTMLElement>('[data-update-progress]');
  const url = box?.dataset.updateProgress;
  const text = box?.querySelector('[data-update-text]');
  if (!box || !url || !text) return;
  const started = Date.now();

  const poll = async (): Promise<void> => {
    try {
      const response = await fetch(url, {
        headers: { accept: 'application/json' },
        cache: 'no-store',
      });
      if (response.ok && response.headers.get('content-type')?.includes('json')) {
        const progress = (await response.json()) as Progress;
        if (!progress.busy) {
          window.location.reload();
          return;
        }
        if (progress.text) text.textContent = progress.text;
      }
    } catch {
      // Restarting: try again in a moment.
    }
    if (Date.now() - started < GIVE_UP_MS) window.setTimeout(() => void poll(), POLL_MS);
  };
  window.setTimeout(() => void poll(), POLL_MS);
}
