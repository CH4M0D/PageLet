/**
 * Colour maths for accessibility (WCAG 2.x contrast) and for turning any
 * accent colour a user picks into a readable light- and dark-theme pair.
 *
 * Lightness is adjusted in OKLCH because equal steps there look equal to the
 * eye, so a fixed hue keeps its character while getting lighter or darker.
 *
 * Pure functions with no Node imports: the admin's live preview bundles this
 * same file, so the browser and server always agree.
 */

export type Rgb = [number, number, number];

/** Minimum ratios from WCAG 2.x level AA. */
export const AA_TEXT = 4.5;
export const AA_NON_TEXT = 3;

/** Theme backgrounds an accent must be readable on. Keep in sync with tokens.css. */
export const LIGHT_BACKGROUNDS = ['#ffffff', '#f4f6f8'] as const;
export const DARK_BACKGROUNDS = ['#121519', '#1a1e24'] as const;

/** Parses #rgb or #rrggbb into 0–255 channels. Returns undefined for anything else. */
export function parseHex(hex: string): Rgb | undefined {
  const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  const digits = match?.[1];
  if (!digits) return undefined;
  const full = digits.length === 3 ? digits.replace(/./g, '$&$&') : digits;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as Rgb;
}

export function toHex(rgb: Rgb): string {
  return `#${rgb
    .map((c) =>
      Math.round(Math.min(255, Math.max(0, c)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

function toLinear(value: number): number {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function fromLinear(value: number): number {
  const c = value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
  return c * 255;
}

export function relativeLuminance([r, g, b]: Rgb): number {
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function requireHex(hex: string): Rgb {
  const rgb = parseHex(hex);
  if (!rgb) throw new Error(`Not a hex colour: ${hex}`);
  return rgb;
}

/** WCAG contrast ratio between two hex colours, from 1 (none) to 21 (black on white). */
export function contrastRatio(foreground: string, background: string): number {
  const a = relativeLuminance(requireHex(foreground));
  const b = relativeLuminance(requireHex(background));
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

interface Oklch {
  l: number;
  c: number;
  h: number;
}

// Matrices from Björn Ottosson's OKLab definition.
function rgbToOklch(rgb: Rgb): Oklch {
  const [r, g, b] = rgb.map(toLinear) as Rgb;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: L, c: Math.hypot(A, B), h: Math.atan2(B, A) };
}

function oklchToRgb({ l: L, c, h }: Oklch): Rgb {
  const A = c * Math.cos(h);
  const B = c * Math.sin(h);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    fromLinear(-0.0041960771 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

const readableOn = (hex: string, backgrounds: readonly string[]): boolean =>
  backgrounds.every((bg) => contrastRatio(hex, bg) >= AA_TEXT);

/**
 * Moves the colour's lightness step by step (keeping hue) until it reads well
 * on every background. Chroma is reduced as lightness nears the ends so the
 * colour stays inside the sRGB range instead of clipping to a different hue.
 */
function shiftUntilReadable(
  hex: string,
  backgrounds: readonly string[],
  direction: 1 | -1,
  minL = 0,
): string {
  const start = rgbToOklch(requireHex(hex));
  let l = direction === 1 ? Math.max(start.l, minL) : start.l;
  for (let step = 0; step <= 100; step++) {
    const edge = direction === 1 ? 1 - l : l;
    const candidate = toHex(oklchToRgb({ l, c: Math.min(start.c, edge * 0.5), h: start.h }));
    if (readableOn(candidate, backgrounds)) return candidate;
    l = Math.min(1, Math.max(0, l + direction * 0.01));
  }
  return direction === 1 ? '#ffffff' : '#000000';
}

export interface AccentPair {
  light: string;
  dark: string;
  /** Text colour for buttons filled with the accent, per theme. */
  lightContrast: string;
  darkContrast: string;
  /** True if the chosen light colour had to be darkened to be readable. */
  adjusted: boolean;
}

function bestTextOn(background: string): string {
  return contrastRatio('#ffffff', background) >= contrastRatio('#111418', background)
    ? '#ffffff'
    : '#111418';
}

/**
 * Turns one picked colour into a readable pair for both themes.
 * `darkOverride` lets hand-tuned presets keep their designed dark colour.
 */
export function deriveAccent(picked: string, darkOverride?: string): AccentPair {
  const normalized = toHex(requireHex(picked));
  const light = readableOn(normalized, LIGHT_BACKGROUNDS)
    ? normalized
    : shiftUntilReadable(normalized, LIGHT_BACKGROUNDS, -1);
  // A dark-theme accent should be clearly light, not just barely passing.
  const dark = darkOverride ?? shiftUntilReadable(normalized, DARK_BACKGROUNDS, 1, 0.75);
  return {
    light,
    dark,
    lightContrast: bestTextOn(light),
    darkContrast: bestTextOn(dark),
    adjusted: light !== normalized,
  };
}

export interface AccentPreset {
  id: string;
  light: string;
  dark: string;
}

/** Accent colours offered in setup and Appearance. Each is checked in tests. */
export const ACCENT_PRESETS: readonly AccentPreset[] = [
  { id: 'teal', light: '#0f6e74', dark: '#5cc8cf' },
  { id: 'blue', light: '#1f5fad', dark: '#7fb0f0' },
  { id: 'violet', light: '#6941c6', dark: '#b9a2f5' },
  { id: 'rose', light: '#b4235a', dark: '#f38fb4' },
  { id: 'green', light: '#2e7d32', dark: '#7fd38a' },
];

export const DEFAULT_ACCENT = '#0f6e74';

export function accentFor(picked: string): AccentPair {
  const preset = ACCENT_PRESETS.find((p) => p.light === picked.toLowerCase());
  return deriveAccent(picked, preset?.dark);
}
