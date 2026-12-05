/**
 * Every text/background pair in the design tokens must pass WCAG AA, in both
 * themes. The test reads client/styles/tokens.css directly, so changing a
 * colour there without checking contrast fails CI.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { AA_NON_TEXT, AA_TEXT, contrastRatio } from '../../src/shared/color.js';
import { CLIENT_STYLES_DIR } from '../../src/shared/paths.js';

const css = readFileSync(path.join(CLIENT_STYLES_DIR, 'tokens.css'), 'utf8');

function tokensFrom(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const block = css.slice(start, css.indexOf('}', start));
  return Object.fromEntries(
    [...block.matchAll(/--(c-[\w-]+):\s*(#[0-9a-f]{3,6})/gi)].map(([, name, value]) => [
      name,
      value,
    ]),
  ) as Record<string, string>;
}

const themes = {
  light: tokensFrom(':root'),
  dark: tokensFrom(":root[data-theme='dark']"),
};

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

describe.each(Object.entries(themes))('%s theme', (_name, tokens) => {
  const colour = (name: string): string => {
    const value = tokens[name];
    if (!value) throw new Error(`Token --${name} is missing`);
    return value;
  };

  it.each(textPairs)('%s on %s meets AA for text', (fg, bg) => {
    expect(contrastRatio(colour(fg), colour(bg))).toBeGreaterThanOrEqual(AA_TEXT);
  });

  it('focus ring (accent) is visible against the page', () => {
    expect(contrastRatio(colour('c-accent'), colour('c-bg'))).toBeGreaterThanOrEqual(AA_NON_TEXT);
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
