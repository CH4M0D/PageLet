/**
 * The Statistics screen's charts, drawn here as SVG so they work without
 * JavaScript and need no chart library or inline styles (the CSP forbids
 * them). Colours come from CSS classes; the admin script only adds tooltips.
 *
 * Every chart has a table beside or under it with the same numbers, so
 * nothing is shown by colour or hover alone.
 */
import { escapeHtml } from '../../shared/html.js';
import { WORLD_MAP, WORLD_MAP_HEIGHT, WORLD_MAP_WIDTH } from './world-map.data.js';

/** Map shading steps, from one visitor (1) to the busiest country (LEVELS). */
export const LEVELS = 5;

export interface Column {
  /** The bar's height. */
  value: number;
  /** Under the axis, when there's room for it; '' for none. */
  axisLabel: string;
  /** Tooltip, first line: the value, which leads. */
  tipValue: string;
  /** Tooltip, second line: what it is. */
  tipLabel: string;
}

const W = 720;
const H = 240;
const PAD = { top: 12, right: 8, bottom: 28, left: 48 };
const BAR_MAX = 24;
const GAP = 2;
const RADIUS = 4;
const MAX_AXIS_LABELS = 8;

/** Round tick values (1, 2 or 5 × a power of ten), about four of them. */
export function niceTicks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 5, 10].find((m) => m * power >= rough) ?? 10) * power;
  const ticks: number[] = [];
  for (let tick = 0; tick < max + step; tick += step) ticks.push(tick);
  return ticks;
}

/** A column with a rounded top and a square foot on the baseline. */
function columnPath(x: number, y: number, width: number, base: number): string {
  const r = Math.min(RADIUS, width / 2, base - y);
  const f = (n: number) => Number(n.toFixed(1));
  return (
    `M${f(x)} ${f(base)}V${f(y + r)}Q${f(x)} ${f(y)} ${f(x + r)} ${f(y)}` +
    `H${f(x + width - r)}Q${f(x + width)} ${f(y)} ${f(x + width)} ${f(y + r)}V${f(base)}Z`
  );
}

/**
 * A column chart of one series. `format` writes the axis ticks.
 * Each column is a focusable group with the tooltip text in data attributes.
 */
export function columnChart(
  columns: readonly Column[],
  options: {
    label: string;
    format: (value: number) => string;
  },
): string {
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;
  const base = PAD.top + plotH;
  const ticks = niceTicks(Math.max(0, ...columns.map((c) => c.value)));
  const top = ticks[ticks.length - 1] ?? 1;
  const y = (value: number) => base - (value / top) * plotH;
  const band = plotW / Math.max(columns.length, 1);
  const barW = Math.max(2, Math.min(BAR_MAX, band - GAP));
  const labelEvery = Math.ceil(columns.length / MAX_AXIS_LABELS);

  const grid = ticks
    .map((tick) => {
      const ty = y(tick).toFixed(1);
      return (
        `<line class="chart__grid" x1="${String(PAD.left)}" x2="${String(W - PAD.right)}" y1="${ty}" y2="${ty}"/>` +
        `<text class="chart__tick" x="${String(PAD.left - 8)}" y="${ty}" text-anchor="end" dominant-baseline="middle">${escapeHtml(options.format(tick))}</text>`
      );
    })
    .join('');

  const bars = columns
    .map((column, index) => {
      const x = PAD.left + index * band;
      const barX = x + (band - barW) / 2;
      const bar =
        column.value > 0
          ? `<path class="chart__bar" d="${columnPath(barX, y(column.value), barW, base)}"/>`
          : '';
      // Every nth label, and always the last (the newest column), dropping a
      // stepped label that would sit too close to it.
      const toLast = columns.length - 1 - index;
      const showLabel =
        column.axisLabel !== '' &&
        (toLast === 0 || (index % labelEvery === 0 && toLast >= Math.max(1, labelEvery * 0.75)));
      const label = showLabel
        ? `<text class="chart__tick" x="${(x + band / 2).toFixed(1)}" y="${String(H - 8)}" text-anchor="middle">${escapeHtml(column.axisLabel)}</text>`
        : '';
      return (
        `<g class="chart__col" tabindex="0" role="listitem" aria-label="${escapeHtml(`${column.tipLabel}: ${column.tipValue}`)}" ` +
        `data-tip-value="${escapeHtml(column.tipValue)}" data-tip-label="${escapeHtml(column.tipLabel)}">` +
        `<rect class="chart__hit" x="${x.toFixed(1)}" y="${String(PAD.top)}" width="${band.toFixed(1)}" height="${String(plotH)}"/>` +
        `${bar}${label}</g>`
      );
    })
    .join('');

  return (
    `<svg class="chart" viewBox="0 0 ${String(W)} ${String(H)}" role="img" aria-label="${escapeHtml(options.label)}">` +
    `${grid}<line class="chart__axis" x1="${String(PAD.left)}" x2="${String(W - PAD.right)}" y1="${String(base)}" y2="${String(base)}"/>` +
    `<g role="list">${bars}</g></svg>`
  );
}

/** How dark a country is drawn: 0 for none, then 1…LEVELS on a log scale (a few busy countries shouldn't wash out the rest). */
export function levelOf(count: number, max: number): number {
  if (count <= 0 || max <= 0) return 0;
  if (max === 1) return LEVELS;
  return Math.max(1, Math.ceil((LEVELS * Math.log(1 + count)) / Math.log(1 + max)));
}

/** The world map, each country shaded by its visitors. */
export function worldMap(
  counts: ReadonlyMap<string, number>,
  options: {
    label: string;
    nameOf: (code: string) => string;
    tipValue: (count: number) => string;
  },
): string {
  const max = Math.max(0, ...counts.values());
  const shapes = WORLD_MAP.map(([code, d]) => {
    const count = counts.get(code) ?? 0;
    const level = levelOf(count, max);
    const name = escapeHtml(options.nameOf(code));
    if (count === 0) return `<path class="map__land" d="${d}"/>`;
    const value = escapeHtml(options.tipValue(count));
    return (
      `<path class="map__land map__land--${String(level)}" d="${d}" tabindex="0" role="listitem" ` +
      `aria-label="${name}: ${value}" data-tip-value="${value}" data-tip-label="${name}"/>`
    );
  }).join('');
  return (
    `<svg class="map" viewBox="0 0 ${String(WORLD_MAP_WIDTH)} ${String(WORLD_MAP_HEIGHT)}" role="img" aria-label="${escapeHtml(options.label)}">` +
    `<g role="list">${shapes}</g></svg>`
  );
}
