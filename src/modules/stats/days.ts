/**
 * Days for statistics, as "YYYY-MM-DD" strings in the site's time zone, so
 * "today" ends at the site owner's midnight, not the server's. Day arithmetic
 * works on the strings alone (as UTC dates), so it never trips over a
 * daylight-saving change.
 */
const formatters = new Map<string, Intl.DateTimeFormat>();

function partsIn(ms: number, timeZone: string): Record<string, string> {
  let format = formatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, format);
  }
  return Object.fromEntries(format.formatToParts(ms).map((part) => [part.type, part.value]));
}

/** The day `ms` falls on in `timeZone`. */
export function dayOf(ms: number, timeZone: string): string {
  const parts = partsIn(ms, timeZone);
  return `${parts.year ?? '1970'}-${parts.month ?? '01'}-${parts.day ?? '01'}`;
}

/** The hour (00–23) `ms` falls in, in `timeZone`. */
export function hourOf(ms: number, timeZone: string): string {
  return partsIn(ms, timeZone).hour ?? '00';
}

const toUtc = (day: string): number => Date.parse(`${day}T00:00:00Z`);

/** The day `count` days after (or before, if negative) `day`. */
export function addDays(day: string, count: number): string {
  return new Date(toUtc(day) + count * 86_400_000).toISOString().slice(0, 10);
}

/** The first day of the month `count` months after `day`'s month. */
export function addMonths(day: string, count: number): string {
  const date = new Date(toUtc(day));
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + count);
  return date.toISOString().slice(0, 10);
}

/** Days from `from` to `to`, both included. */
export function daysBetween(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}
