/**
 * The server's code highlighter, used when pages are published.
 *
 * Each grammar is loaded the first time a page uses its language, with a
 * synchronous require() (Node 24 can require ES modules), so publishing stays
 * synchronous and languages nobody uses never take memory.
 */
import { createRequire } from 'node:module';
import { escapeHtml } from '../shared/html.js';
import { createCodeHighlighter, type Grammar } from './highlight.js';
import { codeLanguage } from './languages.js';
import type { Highlighter } from './types.js';

const require = createRequire(import.meta.url);

let shared: Highlighter | undefined;

/** One highlighter per process: loaded grammars are kept for later pages. */
export function serverHighlighter(): Highlighter {
  shared ??= createServerHighlighter();
  return shared;
}

export function createServerHighlighter(): Highlighter {
  const highlighter = createCodeHighlighter();

  return (code, language) => {
    const grammar = highlighter.grammarFor(language);
    if (!grammar) return undefined;
    if (!highlighter.isLoaded(grammar)) {
      try {
        const module = require(`@shikijs/langs/${grammar}`) as { default: Grammar };
        highlighter.load(module.default);
      } catch {
        return undefined; // Shown plain rather than failing the publish.
      }
    }
    const lines = highlighter.tokens(code, language);
    if (!lines) return undefined;
    const html = lines
      .map((line) =>
        line
          .map((token) =>
            token.className
              ? `<span class="${token.className}">${escapeHtml(token.text)}</span>`
              : escapeHtml(token.text),
          )
          .join(''),
      )
      .join('\n');
    return `<pre class="code__pre"><code class="language-${codeLanguage(language)}">${html}</code></pre>`;
  };
}
