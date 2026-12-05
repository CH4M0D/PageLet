/**
 * Every text/background pair in the design tokens must pass WCAG AA, in both
 * themes, and every accent the app can produce must too. The test reads
 * client/styles/tokens.css directly, so changing a colour there without
 * checking contrast fails CI.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  AA_NON_TEXT,
  AA_TEXT,
  ACCENT_PRESETS,
  contrastRatio,
  DARK_BACKGROUNDS,
  deriveAccent,
  LIGHT_BACKGROUNDS,
} from '../../src/shared/color.js';
import { CLIENT_STYLES_DIR } from '../../src/shared/paths.js';

const css = readFileSync(path.join(CLIENT_STYLES_DIR, 'tokens.css'), 'utf8');

/** Reads `--name: light-dark(#light, #dark)` declarations into one map per theme. */
function readTokens(): { light: Record<string, string>; dark: Record<string, string> } {
  const light: Record<string, string> = {};
  const dark: Record<string, string> = {};
  for (const [, name, l, d] of css.matchAll(
    /--(c-[\w-]+):\s*light-dark\((#[0-9a-f]{3,6}),\s*(#[0-9a-f]{3,6})\)/gi,
  )) {
    if (name && l && d) {
      light[name] = l;
      dark[name] = d;
    }
  }
  return { light, dark };
}

const themes = readTokens();

const textPairs: [string, string][] = [
  ['c-text', 'c-bg'],
  ['c-text', 'c-surface'],
  ['c-muted', 'c-bg'],
  ['c-muted', 'c-surface'],
  ['c-accent', 'c-bg'],
  ['c-accent', 'c-surface'],
  ['c-accent-contrast', 'c-accent'],
  // Callout bodies use the normal text colour; callout labels use the callout colour.
  ...['info', 'tip', 'warning', 'danger'].flatMap((kind): [string, string][] => [
    ['c-text', `c-${kind}-bg`],
    [`c-${kind}`, `c-${kind}-bg`],
  ]),
];

describe.each(Object.entries(themes))('%s theme tokens', (name, tokens) => {
  const colour = (token: string): string => {
    const value = tokens[token];
    if (!value) throw new Error(`Token --${token} is missing`);
    return value;
  };

  it.each(textPairs)('%s on %s meets AA for text', (fg, bg) => {
    expect(contrastRatio(colour(fg), colour(bg))).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it('focus ring (accent) is visible against the page', () => {
    expect(contrastRatio(colour('c-accent'), colour('c-bg'))).toBeGreaterThanOrEqual(AA_NON_TEXT);
  });

  it('matches the backgrounds listed in color.ts', () => {
    const listed = name === 'light' ? LIGHT_BACKGROUNDS : DARK_BACKGROUNDS;
    expect([colour('c-bg'), colour('c-surface')]).toEqual([...listed]);
  });
});

describe('contrastRatio', () => {
  it('matches known values', () => {
    expect(contrastRatio('#000', '#fff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#fff', '#fff')).toBeCloseTo(1, 5);
  });

  it('rejects non-hex input', () => {
    expect(() => contrastRatio('red', '#fff')).toThrow(/hex/);
  });
});

const readable = (accent: ReturnType<typeof deriveAccent>): void => {
  for (const bg of LIGHT_BACKGROUNDS) {
    expect(contrastRatio(accent.light, bg)).toBeGreaterThanOrEqual(AA_TEXT);
  }
  for (const bg of DARK_BACKGROUNDS) {
    expect(contrastRatio(accent.dark, bg)).toBeGreaterThanOrEqual(AA_TEXT);
  }
  expect(contrastRatio(accent.lightContrast, accent.light)).toBeGreaterThanOrEqual(AA_TEXT);
  expect(contrastRatio(accent.darkContrast, accent.dark)).toBeGreaterThanOrEqual(AA_TEXT);
};

describe('accent colours', () => {
  it.each(ACCENT_PRESETS.map((p) => [p.id, p] as const))(
    'preset %s is readable in both themes',
    (_id, preset) => {
      const accent = deriveAccent(preset.light, preset.dark);
      expect(accent.adjusted).toBe(false);
      readable(accent);
    },
  );

  it.each(['#ffd400', '#00ff00', '#ff7f50', '#87ceeb', '#ffffff', '#000000', '#3d2b1f', '#7a00ff'])(
    'any picked colour (%s) becomes readable in both themes',
    (picked) => {
      readable(deriveAccent(picked));
    },
  );

  it('darkens a too-light colour and says so, keeping a good one unchanged', () => {
    expect(deriveAccent('#ffd400').adjusted).toBe(true);
    const good = deriveAccent('#1f5fad');
    expect(good.adjusted).toBe(false);
    expect(good.light).toBe('#1f5fad');
  });
});
