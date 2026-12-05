/**
 * Time helpers. Timestamps are stored as integer milliseconds since the Unix
 * epoch (UTC), which keeps SQL comparisons like `publish_at <= :now` simple.
 *
 * Services take a `Clock` instead of calling Date.now() directly, so tests can
 * control time (for scheduled publishing, session expiry and lockouts).
 */
export type Clock = () => number;

export const systemClock: Clock = () => Date.now();

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/** "5 minutes ago", "yesterday", in the site's language. */
export function formatRelativeTime(ms: number, now: number, locale: string): string {
  const format = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const diff = ms - now;
  const abs = Math.abs(diff);
  if (abs < MINUTE) return format.format(0, 'second');
  if (abs < HOUR) return format.format(Math.round(diff / MINUTE), 'minute');
  if (abs < DAY) return format.format(Math.round(diff / HOUR), 'hour');
  return format.format(Math.round(diff / DAY), 'day');
}

/** A clock for tests that only moves when told to. */
export function fixedClock(start: number): Clock & { advance(ms: number): void } {
  let current = start;
  const clock = (() => current) as Clock & { advance(ms: number): void };
  clock.advance = (ms: number) => {
    current += ms;
  };
  return clock;
}
