/**
 * Small Markdown helpers shared by the block definitions (export) and the
 * importer, so both sides agree on the syntax.
 */
import type { CalloutKind } from './types.js';

/** Callouts are written as GitHub alerts: "> [!NOTE]". */
export const CALLOUT_ALERTS: Record<CalloutKind, string> = {
  info: 'NOTE',
  tip: 'TIP',
  warning: 'WARNING',
  danger: 'CAUTION',
};

/** Puts `prefix` before every line, e.g. "> " for a quote. Blank lines get the trimmed prefix. */
export function prefixLines(text: string, prefix: string): string {
  return text
    .split('\n')
    .map((line) => (line === '' ? prefix.trimEnd() : prefix + line))
    .join('\n');
}

/** First line after `first`, the rest indented by `indent` spaces (list items). */
export function hangingIndent(text: string, first: string): string {
  const pad = ' '.repeat(first.length);
  return text
    .split('\n')
    .map((line, i) => (i === 0 ? first + line : line === '' ? '' : pad + line))
    .join('\n');
}

/** A run of backticks longer than any run inside `text`, at least `min` long. */
export function fenceFor(text: string, char: '`' | '~', min: number): string {
  const runs = text.match(char === '`' ? /`+/g : /~+/g) ?? [];
  const longest = runs.reduce((max, run) => Math.max(max, run.length), 0);
  return char.repeat(Math.max(min, longest + 1));
}

/** Characters that could start Markdown syntax inside ordinary text. */
export function escapeText(text: string): string {
  return text.replace(/[\\`*_[\]<>~|]/g, '\\$&').replace(/==/g, '=\\=');
}

/** Text that would read as a heading, list, quote or rule at the start of a line. */
export function escapeLineStart(text: string): string {
  return text
    .replace(/^(\s*)(#{1,6}(?=\s|$)|[-+](?=\s|$)|-{3,}|={3,})/gm, '$1\\$2')
    .replace(/^(\s*\d{1,9})([.)])(?=\s|$)/gm, '$1\\$2');
}

/** A link or image address, wrapped in <…> when it has spaces or parentheses. */
export function markdownUrl(url: string): string {
  return /[\s()<>]/.test(url) ? `<${url.replace(/[<>]/g, encodeURIComponent)}>` : url;
}
