/**
 * The "Schedule" dialog: pick when the page goes live. The time is entered
 * and shown in this browser's time zone and sent as an exact moment, so it
 * means the same thing whoever opens the page later.
 */

export interface ScheduleDialog {
  open(current: number | null): void;
}

/** "2026-12-08T09:00" in local time, as <input type="datetime-local"> wants it. */
function toLocalInput(ms: number): string {
  const date = new Date(ms);
  const pad = (n: number): string => String(n).padStart(2, '0');
  return (
    `${String(date.getFullYear())}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  );
}

/** A date and time in the reader's language and time zone. */
export function formatDateTime(ms: number): string {
  return new Intl.DateTimeFormat(document.documentElement.lang || undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(ms);
}

export function createScheduleDialog(options: {
  dialog: HTMLDialogElement;
  label: (key: string) => string;
  /** Schedules the page; a rejection's message is shown in the dialog. */
  submit: (at: number) => Promise<void>;
}): ScheduleDialog {
  const { dialog, label } = options;
  const find = <T extends Element>(selector: string, kind: new () => T): T => {
    const element = dialog.querySelector(selector);
    if (!(element instanceof kind)) throw new Error(`Schedule dialog is missing ${selector}`);
    return element;
  };
  const form = find('[data-schedule-form]', HTMLFormElement);
  const input = find('[data-schedule-at]', HTMLInputElement);
  const zone = find('[data-schedule-zone]', HTMLElement);
  const error = find('[data-schedule-error]', HTMLElement);
  const submitButton = find('[data-schedule-submit]', HTMLButtonElement);
  const cancel = find('[data-schedule-cancel]', HTMLButtonElement);

  const showError = (text: string): void => {
    error.textContent = text;
    error.hidden = text === '';
  };

  zone.textContent = label('schedule.zone').replace(
    '{zone}',
    Intl.DateTimeFormat().resolvedOptions().timeZone,
  );

  cancel.addEventListener('click', () => {
    dialog.close();
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const at = new Date(input.value).getTime();
    if (input.value === '' || Number.isNaN(at)) {
      showError(label('schedule.invalid'));
      return;
    }
    showError('');
    submitButton.disabled = true;
    options
      .submit(at)
      .then(() => {
        dialog.close();
      })
      .catch((reason: unknown) => {
        showError(reason instanceof Error ? reason.message : label('status.failed'));
      })
      .finally(() => {
        submitButton.disabled = false;
      });
  });

  return {
    open(current) {
      const now = Date.now();
      // Suggest the next full hour, at least half an hour from now.
      const suggestion = new Date(now + 30 * 60_000);
      suggestion.setMinutes(60, 0, 0);
      input.min = toLocalInput(now);
      input.value = toLocalInput(
        current !== null && current > now ? current : suggestion.getTime(),
      );
      showError('');
      dialog.showModal();
      input.focus();
    },
  };
}
