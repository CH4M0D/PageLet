/**
 * Password strength meter for fields marked `data-strength='["Very weak", …]'`.
 *
 * Uses zxcvbn, which estimates how many guesses an attacker would need
 * (catching "Password123!" as weak) instead of counting symbols. Its
 * dictionaries are large, so they are downloaded only when someone starts
 * typing a password, not when the page opens.
 */
type Checker = (password: string) => { score: number; warning: string };

let checker: Promise<Checker> | undefined;
const loadChecker = (): Promise<Checker> => {
  checker ??= import('./zxcvbn.js').then((module) => module.check);
  return checker;
};

function attachMeter(input: HTMLInputElement): void {
  let labels: string[];
  try {
    labels = JSON.parse(input.dataset.strength ?? '[]') as string[];
  } catch {
    return;
  }

  const meter = document.createElement('div');
  meter.className = 'strength';
  meter.hidden = true;
  const bar = document.createElement('div');
  bar.className = 'strength__bar';
  bar.setAttribute('aria-hidden', 'true');
  bar.append(...Array.from({ length: 4 }, () => document.createElement('span')));
  const label = document.createElement('span');
  label.className = 'strength__label';
  label.setAttribute('aria-live', 'polite');
  meter.append(bar, label);

  // Place it after the input (or after its show/hide wrapper).
  (input.closest('.password') ?? input).after(meter);

  let timer: number | undefined;
  input.addEventListener('input', () => {
    window.clearTimeout(timer);
    const check = loadChecker();
    timer = window.setTimeout(() => {
      if (!input.value) {
        meter.hidden = true;
        return;
      }
      void check.then((run) => {
        const { score, warning } = run(input.value.slice(0, 100));
        meter.hidden = false;
        meter.dataset.score = String(score);
        label.textContent = `${labels[score] ?? ''}${warning ? ` · ${warning}` : ''}`;
      });
    }, 150);
  });
}

// Wait a tick so the show/hide wrapper from admin.js exists first.
queueMicrotask(() => {
  document.querySelectorAll<HTMLInputElement>('input[data-strength]').forEach(attachMeter);
});
