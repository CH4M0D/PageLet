/**
 * Saves the draft shortly after typing stops, and at least every few
 * seconds during long bursts of typing.
 *
 * Only one save runs at a time; edits made during a save trigger another
 * one afterwards. Failed saves retry with growing pauses. A conflict
 * (the page was changed elsewhere) stops saving for good, so this tab can
 * never overwrite someone else's work.
 */

export type SaveStatus = 'saved' | 'saving' | 'unsaved' | 'failed' | 'conflict';

export class ConflictError extends Error {}

const QUIET_DELAY = 1000;
const MAX_WAIT = 10_000;
const RETRY_DELAYS = [2000, 5000, 10_000, 30_000];

export function createAutosave(options: {
  save: () => Promise<void>;
  onStatus: (status: SaveStatus) => void;
}) {
  let dirty = false;
  let running: Promise<void> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let firstDirtyAt = 0;
  let failures = 0;
  let stopped = false;

  const schedule = (delay: number): void => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      void run();
    }, delay);
  };

  async function run(): Promise<void> {
    if (stopped) return;
    if (running) return running;
    if (!dirty) return;
    clearTimeout(timer);
    dirty = false;
    options.onStatus('saving');
    running = options
      .save()
      .then(() => {
        failures = 0;
        options.onStatus(dirty ? 'unsaved' : 'saved');
      })
      .catch((error: unknown) => {
        dirty = true;
        if (error instanceof ConflictError) {
          stopped = true;
          options.onStatus('conflict');
          return;
        }
        options.onStatus('failed');
        schedule(RETRY_DELAYS[Math.min(failures, RETRY_DELAYS.length - 1)] ?? 30_000);
        failures++;
      })
      .finally(() => {
        running = null;
      });
    await running;
    // Changes made while saving get their own save. (A function, because
    // TypeScript can't see that the save callbacks changed these variables.)
    if (needsAnotherSave()) schedule(QUIET_DELAY);
  }

  function needsAnotherSave(): boolean {
    return dirty && !stopped && failures === 0;
  }

  window.addEventListener('beforeunload', (event) => {
    if (dirty || running) event.preventDefault();
  });

  return {
    /** Call on every edit. */
    changed(): void {
      if (stopped) return;
      if (!dirty) firstDirtyAt = Date.now();
      dirty = true;
      options.onStatus('unsaved');
      const waited = Date.now() - firstDirtyAt;
      schedule(waited >= MAX_WAIT ? 0 : Math.min(QUIET_DELAY, MAX_WAIT - waited));
    },
    /** Saves now and resolves once nothing is left unsaved. Rejects if that's impossible. */
    async flush(): Promise<void> {
      while ((dirty || running) && !stopped) {
        await (running ?? run());
        if (dirty && failures > 0) throw new Error('save failed');
      }
      if (stopped) throw new ConflictError();
    },
  };
}
