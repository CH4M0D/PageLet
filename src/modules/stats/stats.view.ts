/**
 * Turns a statistics report into what the Statistics screen shows: names
 * for paths and countries, numbers in the site's language, the change from
 * the previous period, and the charts.
 */
import type { MessageKey, Translate } from '../../i18n/index.js';
import { columnChart, LEVELS, worldMap } from './charts.js';
import { OTHER_KEY, type KeyCount } from './stats.repository.js';
import type { Live, Range, Report, SeriesPoint } from './stats.service.js';

export interface Row {
  /** What is shown. */
  label: string;
  /** A second line: the path under a page title, or where a broken link was found. */
  detail: string;
  /** Opens the page, for rows that are pages on this site. */
  href: string | undefined;
  count: number;
  /** Formatted count. */
  value: string;
  /** Share of the list's largest count, 0–100, for the bar. */
  bar: number;
}

export interface Tile {
  label: string;
  value: string;
  /** "+12 % vs previous 7 days", or '' when there's nothing to compare with. */
  delta: string;
  trend: 'up' | 'down' | 'flat';
}

export interface StatsView {
  range: Range;
  ranges: { id: Range; label: string; current: boolean }[];
  periodLabel: string;
  tiles: Tile[];
  chartSvg: string;
  chartTitle: string;
  table: { label: string; visitors: string; views: string }[];
  hasData: boolean;
  mapSvg: string;
  levels: number;
  mapMax: string;
  lists: { id: string; title: string; hint: string; rows: Row[]; empty: string }[];
}

/** Titles of this site's pages, for showing them by name. */
export type TitleOf = (path: string) => string | undefined;

const RANGE_LABELS: Record<Range, MessageKey> = {
  today: 'stats.ranges.today',
  '7d': 'stats.ranges.7d',
  '30d': 'stats.ranges.30d',
  '12m': 'stats.ranges.12m',
};

const PREVIOUS_LABELS: Record<Range, MessageKey> = {
  today: 'stats.previous.today',
  '7d': 'stats.previous.7d',
  '30d': 'stats.previous.30d',
  '12m': 'stats.previous.12m',
};

export function createFormatters(locale: string) {
  const number = new Intl.NumberFormat(locale);
  const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });
  const percent = new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: 0,
    signDisplay: 'exceptZero',
  });
  let regions: Intl.DisplayNames | undefined;
  try {
    regions = new Intl.DisplayNames([locale], { type: 'region' });
  } catch {
    regions = undefined;
  }
  return {
    number: (n: number) => number.format(n),
    /** Short form for axis ticks: 1,000 stays whole, 12,000 becomes 12K. */
    tick: (n: number) => (n < 10_000 ? number.format(n) : compact.format(n)),
    percent: (n: number) => percent.format(n),
    country: (code: string) => {
      try {
        return regions?.of(code) ?? code;
      } catch {
        return code;
      }
    },
  };
}

type Formatters = ReturnType<typeof createFormatters>;

function rows(
  items: readonly KeyCount[],
  make: (item: KeyCount) => Omit<Row, 'count' | 'value' | 'bar'>,
  f: Formatters,
): Row[] {
  const max = Math.max(1, ...items.map((item) => item.count));
  return items.map((item) => ({
    ...make(item),
    count: item.count,
    value: f.number(item.count),
    bar: Math.round((item.count / max) * 1000) / 10,
  }));
}

function delta(
  now: number,
  before: number,
  range: Range,
  t: Translate,
  f: Formatters,
): Pick<Tile, 'delta' | 'trend'> {
  if (before === 0) return { delta: '', trend: 'flat' };
  const change = (now - before) / before;
  return {
    delta: t('stats.delta', { change: f.percent(change), period: t(PREVIOUS_LABELS[range]) }),
    trend: change > 0.005 ? 'up' : change < -0.005 ? 'down' : 'flat',
  };
}

export function buildStatsView(
  report: Report,
  options: { t: Translate; locale: string; titleOf: TitleOf },
): StatsView {
  const { t, titleOf } = options;
  const f = createFormatters(options.locale);
  const dateFormat = new Intl.DateTimeFormat(options.locale, {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
  const monthFormat = new Intl.DateTimeFormat(options.locale, {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const weekday = new Intl.DateTimeFormat(options.locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

  const pointLabel = (point: SeriesPoint): { axis: string; full: string } => {
    if (report.unit === 'hour')
      return { axis: `${point.label}:00`, full: `${point.label}:00–${point.label}:59` };
    if (report.unit === 'month') {
      const ms = Date.parse(`${point.label}-01T00:00:00Z`);
      return { axis: monthFormat.format(ms), full: monthFormat.format(ms) };
    }
    const ms = Date.parse(`${point.label}T00:00:00Z`);
    return { axis: dateFormat.format(ms), full: weekday.format(ms) };
  };

  /** A path shown by its page's title, with the path underneath. */
  const pageRow = (item: KeyCount): Omit<Row, 'count' | 'value' | 'bar'> => {
    if (item.key === OTHER_KEY) return { label: t('stats.otherRows'), detail: '', href: undefined };
    if (item.key === '/') return { label: t('stats.home'), detail: '/', href: '/' };
    if (item.key === '/search')
      return { label: t('stats.searchPage'), detail: '/search', href: '/search' };
    const title = titleOf(item.key);
    return { label: title ?? item.key, detail: title ? item.key : '', href: item.key };
  };
  const plainRow =
    (empty: MessageKey) =>
    (item: KeyCount): Omit<Row, 'count' | 'value' | 'bar'> => ({
      label: item.key === OTHER_KEY ? t('stats.otherRows') : item.key || t(empty),
      detail: '',
      href: undefined,
    });
  const deviceRow = (item: KeyCount): Omit<Row, 'count' | 'value' | 'bar'> => ({
    label: ['desktop', 'mobile', 'tablet'].includes(item.key)
      ? t(`stats.devices.${item.key as 'desktop' | 'mobile' | 'tablet'}`)
      : item.key,
    detail: '',
    href: undefined,
  });

  const counts = new Map(
    report.countries.filter((row) => row.key).map((row) => [row.key, row.count]),
  );
  const mapMax = Math.max(0, ...counts.values());
  const visitorsLabel = (count: number) =>
    t('stats.visitorsCount', { count, value: f.number(count) });

  const columns = report.series.map((point) => {
    const label = pointLabel(point);
    return {
      value: point.visitors,
      axisLabel: label.axis,
      tipValue: visitorsLabel(point.visitors),
      tipLabel: `${label.full} · ${t('stats.viewsCount', { count: point.views, value: f.number(point.views) })}`,
    };
  });

  return {
    range: report.range,
    ranges: (['today', '7d', '30d', '12m'] as const).map((id) => ({
      id,
      label: t(RANGE_LABELS[id]),
      current: id === report.range,
    })),
    periodLabel: t(RANGE_LABELS[report.range]),
    tiles: [
      {
        label: t('stats.tiles.visitors'),
        value: f.number(report.totals.visitors),
        ...delta(report.totals.visitors, report.previous.visitors, report.range, t, f),
      },
      {
        label: t('stats.tiles.views'),
        value: f.number(report.totals.views),
        ...delta(report.totals.views, report.previous.views, report.range, t, f),
      },
      {
        label: t('stats.tiles.perVisitor'),
        value:
          report.totals.visitors > 0
            ? new Intl.NumberFormat(options.locale, { maximumFractionDigits: 1 }).format(
                report.totals.views / report.totals.visitors,
              )
            : '–',
        delta: '',
        trend: 'flat',
      },
    ],
    chartTitle:
      report.unit === 'hour'
        ? t('stats.chart.byHour')
        : report.unit === 'month'
          ? t('stats.chart.byMonth')
          : t('stats.chart.byDay'),
    chartSvg: columnChart(columns, { label: t('stats.chart.label'), format: f.tick }),
    table: report.series.map((point) => ({
      label: pointLabel(point).full,
      visitors: f.number(point.visitors),
      views: f.number(point.views),
    })),
    hasData: report.totals.views > 0,
    mapSvg: worldMap(counts, {
      label: t('stats.map.label'),
      nameOf: f.country,
      tipValue: visitorsLabel,
    }),
    levels: LEVELS,
    mapMax: f.number(mapMax),
    lists: [
      {
        id: 'pages',
        title: t('stats.lists.pages'),
        hint: t('stats.lists.pagesHint'),
        rows: rows(report.pages, pageRow, f),
        empty: t('stats.empty'),
      },
      {
        id: 'entries',
        title: t('stats.lists.entries'),
        hint: t('stats.lists.entriesHint'),
        rows: rows(report.entries, pageRow, f),
        empty: t('stats.empty'),
      },
      {
        id: 'sources',
        title: t('stats.lists.sources'),
        hint: t('stats.lists.sourcesHint'),
        rows: rows(report.sources, plainRow('stats.direct'), f),
        empty: t('stats.empty'),
      },
      {
        id: 'countries',
        title: t('stats.map.countries'),
        hint: '',
        rows: rows(
          report.countries.slice(0, 10),
          (item) => ({
            label:
              item.key === OTHER_KEY
                ? t('stats.otherRows')
                : item.key
                  ? f.country(item.key)
                  : t('stats.unknownCountry'),
            detail: '',
            href: undefined,
          }),
          f,
        ),
        empty: t('stats.empty'),
      },
      {
        id: 'devices',
        title: t('stats.lists.devices'),
        hint: '',
        rows: rows(report.devices, deviceRow, f),
        empty: t('stats.empty'),
      },
      {
        id: 'browsers',
        title: t('stats.lists.browsers'),
        hint: '',
        rows: rows(report.browsers, plainRow('stats.otherRows'), f),
        empty: t('stats.empty'),
      },
      {
        id: 'systems',
        title: t('stats.lists.systems'),
        hint: '',
        rows: rows(report.systems, plainRow('stats.otherRows'), f),
        empty: t('stats.empty'),
      },
      {
        id: 'searches',
        title: t('stats.lists.searches'),
        hint: t('stats.lists.searchesHint'),
        rows: rows(report.searches, plainRow('stats.otherRows'), f),
        empty: t('stats.emptySearches'),
      },
      {
        id: 'searches-none',
        title: t('stats.lists.searchesNone'),
        hint: t('stats.lists.searchesNoneHint'),
        rows: rows(report.searchesNone, plainRow('stats.otherRows'), f),
        empty: t('stats.emptySearchesNone'),
      },
      {
        id: 'missing',
        title: t('stats.lists.missing'),
        hint: t('stats.lists.missingHint'),
        rows: rows(
          report.missing,
          (item) => {
            const from = report.missing.find((row) => row.key === item.key)?.from;
            return {
              label: item.key === OTHER_KEY ? t('stats.otherRows') : item.key,
              detail: from ? t('stats.linkedFrom', { page: titleOf(from) ?? from }) : '',
              href: undefined,
            };
          },
          f,
        ),
        empty: t('stats.emptyMissing'),
      },
    ],
  };
}

/** The live box's numbers, as JSON for the admin script. */
export function liveView(live: Live, options: { t: Translate; locale: string; titleOf: TitleOf }) {
  const f = createFormatters(options.locale);
  return {
    visitors: live.visitors,
    visitorsNumber: f.number(live.visitors),
    visitorsText: options.t('stats.live.count', {
      count: live.visitors,
      value: f.number(live.visitors),
    }),
    todayText: options.t('admin.dashboard.stats.today', {
      visitors: f.number(live.today.visitors),
      views: f.number(live.today.views),
    }),
    todayVisitors: f.number(live.today.visitors),
    todayViews: f.number(live.today.views),
    pages: live.pages.map((page) => ({
      path: page.key,
      title:
        page.key === '/'
          ? options.t('stats.home')
          : page.key === '/search'
            ? options.t('stats.searchPage')
            : (options.titleOf(page.key) ?? page.key),
      count: f.number(page.count),
    })),
  };
}
