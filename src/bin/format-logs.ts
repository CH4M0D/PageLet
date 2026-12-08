/**
 * Turns the app's JSON log lines into short readable ones, for `pagelet logs`:
 *
 *   docker compose logs app | node dist/bin/format-logs.js
 *
 *   2026-12-07 14:03:11  info   request completed  GET /admin 200 (12 ms)
 *   2026-12-07 14:05:40  ERROR  background job failed  job=backups: disk full
 *
 * Lines that aren't JSON (startup messages) are printed as they are.
 */
import { createInterface } from 'node:readline';

const LEVELS: Record<number, string> = {
  10: 'trace',
  20: 'debug',
  30: 'info ',
  40: 'WARN ',
  50: 'ERROR',
  60: 'FATAL',
};

const str = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number' ? String(value) : '';

function format(line: string): string {
  // Compose prefixes lines with "app-1  | " unless --no-log-prefix is used.
  const body = line.replace(/^[\w.-]+\s+\|\s/, '');
  if (!body.startsWith('{')) return body;
  let entry: Record<string, unknown>;
  try {
    entry = JSON.parse(body) as Record<string, unknown>;
  } catch {
    return body;
  }
  const time = typeof entry.time === 'number' ? new Date(entry.time) : undefined;
  const when = time ? time.toISOString().replace('T', ' ').slice(0, 19) : '';
  const level = typeof entry.level === 'number' ? (LEVELS[entry.level] ?? 'info ') : 'info ';
  const parts = [str(entry.msg)];

  const req = entry.req as Record<string, unknown> | undefined;
  const res = entry.res as Record<string, unknown> | undefined;
  if (req) parts.push(`${str(req.method)} ${str(req.url)}`.trim());
  if (res?.statusCode !== undefined) parts.push(str(res.statusCode));
  if (typeof entry.responseTime === 'number')
    parts.push(`(${String(Math.round(entry.responseTime))} ms)`);
  for (const key of ['job', 'filename', 'signal']) {
    if (entry[key] !== undefined) parts.push(`${key}=${str(entry[key])}`);
  }
  const err = entry.err as Record<string, unknown> | undefined;
  if (err) parts.push(`: ${str(err.message) || str(err.type)}`);
  return `${when}  ${level}  ${parts.filter(Boolean).join('  ')}`;
}

const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
for await (const line of lines) process.stdout.write(`${format(line)}\n`);
