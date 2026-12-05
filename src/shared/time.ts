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

/** A clock for tests that only moves when told to. */
export function fixedClock(start: number): Clock & { advance(ms: number): void } {
  let current = start;
  const clock = (() => current) as Clock & { advance(ms: number): void };
  clock.advance = (ms: number) => {
    current += ms;
  };
  return clock;
}
