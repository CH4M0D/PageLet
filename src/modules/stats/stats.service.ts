/**
 * Visitor statistics, counted on this server without cookies.
 *
 * A visitor is a hash of today's random key, their IP address and their
 * browser's user agent. Only the hash is kept, and only until the day ends;
 * the key is then replaced, so nobody (us included) can link visits across
 * days or turn a hash back into an address. Everything else is a count per
 * day: views per page, and per visitor and day their entry page, source,
 * country, device, browser and system.
 *
 * Counting never gets in a reader's way: any failure is logged and the page
 * is served as usual (see stats.hooks.ts).
 */
import { createHash, randomBytes } from 'node:crypto';
import { assertCan } from '../auth/permissions.js';
import type { SettingsService } from '../settings/settings.service.js';
import { siteTimeZone } from '../settings/site.settings.js';
import type { Actor } from '../../shared/types.js';
import { MINUTE, type Clock } from '../../shared/time.js';
import { addDays, addMonths, dayOf, daysBetween, hourOf } from './days.js';
import type { CountryLookup } from './geoip.js';
import type { KeyCount, StatKind, StatsRepository } from './stats.repository.js';
import { statsDailyKey, statsEnabled } from './stats.settings.js';
import {
  browserOf,
  cleanSearch,
  deviceOf,
  internalReferrer,
  isCountable,
  sourceOf,
  systemOf,
  type Hit,
} from './visitor.js';

export const RANGES = ['today', '7d', '30d', '12m'] as const;
export type Range = (typeof RANGES)[number];

/** "Right now" means seen in the last five minutes. */
export const LIVE_WINDOW = 5 * MINUTE;
/** Statistics older than this are deleted (a little over two years, to compare a year with the one before). */
export const KEEP_DAYS = 760;
/** Instant search: the words a reader stops at, after this long without typing more. */
export const SEARCH_SETTLE = 10_000;
const LIVE_MAX = 20_000;
const PENDING_MAX = 5_000;

export interface Totals {
  visitors: number;
  views: number;
}

export interface SeriesPoint {
  /** A day (YYYY-MM-DD), a month (YYYY-MM) or an hour (00–23). */
  label: string;
  visitors: number;
  views: number;
}

export interface MissingRow extends KeyCount {
  /** The page on this site that most often linked to it, if any. */
  from: string | undefined;
}

export interface Report {
  range: Range;
  from: string;
  to: string;
  /** What the series' labels are. */
  unit: 'hour' | 'day' | 'month';
  totals: Totals;
  previous: Totals;
  series: SeriesPoint[];
  pages: KeyCount[];
  entries: KeyCount[];
  sources: KeyCount[];
  countries: KeyCount[];
  devices: KeyCount[];
  browsers: KeyCount[];
  systems: KeyCount[];
  searches: KeyCount[];
  searchesNone: KeyCount[];
  missing: MissingRow[];
}

export interface Live {
  visitors: number;
  pages: KeyCount[];
  today: Totals;
}

export interface StatsService {
  enabled(): boolean;
  setEnabled(actor: Actor, on: boolean): void;
  /** A public page was read. */
  pageView(hit: Hit): void;
  /** A public address answered "not found". */
  notFound(hit: Hit): void;
  /** A reader searched the site. */
  search(hit: Hit, query: string, results: number): void;
  live(): Live;
  report(range: Range): Report;
  /** Run every minute: counts settled searches, deletes old data and yesterday's hashes. */
  runScheduled(): void;
}

interface PendingSearch {
  day: string;
  key: string;
  found: boolean;
  at: number;
}

const TOP = 10;

export function createStatsService(deps: {
  repository: StatsRepository;
  settings: SettingsService;
  country: CountryLookup;
  clock: Clock;
}): StatsService {
  const { repository, settings, clock } = deps;
  const live = new Map<string, { at: number; path: string }>();
  const pending = new Map<string, PendingSearch>();

  const zone = (): string => settings.get(siteTimeZone);
  const today = (): string => dayOf(clock(), zone());

  /** Today's key, made when the day changes. Yesterday's hashes go with the old key. */
  const dailyKey = (day: string): string => {
    const current = settings.get(statsDailyKey);
    if (current?.day === day) return current.key;
    const key = randomBytes(32).toString('hex');
    settings.set(statsDailyKey, { day, key });
    repository.deleteVisitorsBefore(day);
    return key;
  };

  const hashOf = (hit: Hit, day: string): string =>
    createHash('sha256')
      .update(`${dailyKey(day)}\n${hit.ip}\n${hit.userAgent}`)
      .digest('hex')
      .slice(0, 32);

  const active = (hit: Hit): boolean => settings.get(statsEnabled) && isCountable(hit);

  const flushSearches = (all: boolean): void => {
    const now = clock();
    for (const [hash, search] of pending) {
      if (!all && now - search.at < SEARCH_SETTLE) continue;
      pending.delete(hash);
      const items: [StatKind, string][] = [['search', search.key]];
      if (!search.found) items.push(['search-none', search.key]);
      repository.bump(search.day, items);
    }
  };

  const pruneLive = (): void => {
    const since = clock() - LIVE_WINDOW;
    for (const [hash, seen] of live) if (seen.at < since) live.delete(hash);
  };

  const totals = (from: string, to: string): Totals => ({
    visitors: repository.total('visitors', from, to),
    views: repository.total('views', from, to),
  });

  /**
   * Yesterday up to this hour, so part of today isn't compared with all of
   * yesterday. Visitors per hour are each visitor's first hour that day.
   */
  const soFarYesterday = (): Totals => {
    const yesterday = addDays(today(), -1);
    const hour = hourOf(clock(), zone());
    const sum = (kind: StatKind) =>
      repository
        .top(kind, yesterday, yesterday, 24)
        .filter((row) => row.key <= hour)
        .reduce((total, row) => total + row.count, 0);
    return { visitors: sum('hour-visitors'), views: sum('hour-views') };
  };

  /** The days a range covers, and how its chart is grouped. */
  const span = (range: Range, end: string): { from: string; unit: Report['unit'] } => {
    switch (range) {
      case 'today':
        return { from: end, unit: 'hour' };
      case '7d':
        return { from: addDays(end, -6), unit: 'day' };
      case '30d':
        return { from: addDays(end, -29), unit: 'day' };
      case '12m':
        return { from: addMonths(end, -11), unit: 'month' };
    }
  };

  const series = (unit: Report['unit'], from: string, to: string): SeriesPoint[] => {
    if (unit === 'hour') {
      const visitors = new Map(
        repository.top('hour-visitors', from, to, 24).map((r) => [r.key, r.count]),
      );
      const views = new Map(
        repository.top('hour-views', from, to, 24).map((r) => [r.key, r.count]),
      );
      // Only up to the current hour: later hours haven't happened yet.
      const last = from === today() ? Number(hourOf(clock(), zone())) : 23;
      return Array.from({ length: last + 1 }, (_, hour) => {
        const label = String(hour).padStart(2, '0');
        return { label, visitors: visitors.get(label) ?? 0, views: views.get(label) ?? 0 };
      });
    }
    const visitors = repository.perDay('visitors', from, to);
    const views = repository.perDay('views', from, to);
    const group = (day: string): string => (unit === 'month' ? day.slice(0, 7) : day);
    const points = new Map<string, SeriesPoint>();
    for (const day of daysBetween(from, to)) {
      const label = group(day);
      if (!points.has(label)) points.set(label, { label, visitors: 0, views: 0 });
    }
    for (const row of visitors) {
      const point = points.get(group(row.day));
      if (point) point.visitors += row.count;
    }
    for (const row of views) {
      const point = points.get(group(row.day));
      if (point) point.views += row.count;
    }
    return [...points.values()];
  };

  return {
    enabled: () => settings.get(statsEnabled),

    setEnabled(actor, on) {
      assertCan(actor, 'settings.manage');
      settings.set(statsEnabled, on);
      if (!on) {
        repository.clear();
        settings.clear(statsDailyKey);
        live.clear();
        pending.clear();
      }
    },

    pageView(hit) {
      if (!active(hit)) return;
      const now = clock();
      const day = dayOf(now, zone());
      const hour = hourOf(now, zone());
      const hash = hashOf(hit, day);
      const items: [StatKind, string][] = [
        ['views', ''],
        ['hour-views', hour],
        ['page', hit.path],
      ];
      if (repository.addVisitor(day, hash)) {
        items.push(
          ['visitors', ''],
          ['hour-visitors', hour],
          ['entry', hit.path],
          ['source', sourceOf(hit)],
          ['country', deps.country(hit.ip) ?? ''],
          ['device', deviceOf(hit.userAgent)],
          ['browser', browserOf(hit.userAgent)],
          ['os', systemOf(hit.userAgent)],
        );
      }
      repository.bump(day, items);
      if (live.size >= LIVE_MAX) pruneLive();
      if (live.size < LIVE_MAX) live.set(hash, { at: now, path: hit.path });
    },

    notFound(hit) {
      if (!active(hit)) return;
      const items: [StatKind, string][] = [['missing', hit.path]];
      const from = internalReferrer(hit);
      if (from && from !== hit.path) items.push(['missing-from', `${hit.path}\n${from}`]);
      repository.bump(today(), items);
    },

    search(hit, query, results) {
      if (!active(hit)) return;
      const key = cleanSearch(query);
      if (!key) return;
      const now = clock();
      const day = dayOf(now, zone());
      const hash = hashOf(hit, day);
      const previous = pending.get(hash);
      // Still typing (or deleting) the same search: keep only the latest words.
      const sameSearch =
        previous !== undefined &&
        now - previous.at < SEARCH_SETTLE &&
        (key.startsWith(previous.key) || previous.key.startsWith(key));
      if (previous && !sameSearch) {
        pending.delete(hash);
        const items: [StatKind, string][] = [['search', previous.key]];
        if (!previous.found) items.push(['search-none', previous.key]);
        repository.bump(previous.day, items);
      }
      if (pending.size >= PENDING_MAX) flushSearches(true);
      pending.set(hash, { day, key, found: results > 0, at: now });
      flushSearches(false);
    },

    live() {
      pruneLive();
      const pages = new Map<string, number>();
      for (const seen of live.values()) pages.set(seen.path, (pages.get(seen.path) ?? 0) + 1);
      const day = today();
      return {
        visitors: live.size,
        pages: [...pages]
          .map(([key, count]) => ({ key, count }))
          .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
          .slice(0, TOP),
        today: totals(day, day),
      };
    },

    report(range) {
      // Searches still settling belong in the numbers someone is looking at.
      flushSearches(true);
      const to = today();
      const { from, unit } = span(range, to);
      const length = daysBetween(from, to).length;
      const previousTo = addDays(from, -1);
      const previousFrom =
        unit === 'month' ? addMonths(from, -12) : addDays(previousTo, 1 - length);
      const top = (kind: StatKind, limit = TOP) => repository.top(kind, from, to, limit);

      // The page that most often linked to each broken address.
      const linkedFrom = new Map<string, string>();
      for (const row of top('missing-from', 500)) {
        const [path = '', from = ''] = row.key.split('\n');
        if (!linkedFrom.has(path)) linkedFrom.set(path, from);
      }

      return {
        range,
        from,
        to,
        unit,
        totals: totals(from, to),
        previous: range === 'today' ? soFarYesterday() : totals(previousFrom, previousTo),
        series: series(unit, from, to),
        pages: top('page'),
        entries: top('entry'),
        sources: top('source'),
        countries: top('country', 300),
        devices: top('device'),
        browsers: top('browser'),
        systems: top('os'),
        searches: top('search'),
        searchesNone: top('search-none'),
        missing: top('missing').map((row) => ({ ...row, from: linkedFrom.get(row.key) })),
      };
    },

    runScheduled() {
      flushSearches(false);
      pruneLive();
      if (!settings.get(statsEnabled)) return;
      const day = today();
      // Replaces the key at midnight even when nobody visits.
      dailyKey(day);
      repository.deleteBefore(addDays(day, -KEEP_DAYS));
    },
  };
}
