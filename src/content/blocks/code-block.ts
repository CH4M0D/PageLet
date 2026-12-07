/**
 * Code blocks with a language label and an optional file name.
 *
 * Only languages from ../languages.ts are accepted (known aliases are mapped,
 * anything else shows as plain text), so the language can safely become a
 * CSS class. Highlighting
 * is pluggable: without a highlighter the code is shown escaped and plain.
 */
import { escapeHtml } from '../../shared/html.js';
import { CODE_LANGUAGES, codeLanguage } from '../languages.js';
import { fenceFor } from '../markdown-syntax.js';
import { attrString, type BlockSpec } from '../types.js';

export { CODE_LANGUAGES, codeLanguage };

export const codeBlock: BlockSpec = {
  type: 'codeBlock',
  block: true,
  render(node, ctx) {
    const language = codeLanguage(attrString(node, 'language'));
    const filename = attrString(node, 'filename').trim().slice(0, 200);
    const code = ctx.text(node);
    const highlighted = language === 'plaintext' ? undefined : ctx.highlight?.(code, language);

    const header =
      `<div class="code__header">` +
      (filename ? `<span class="code__filename">${escapeHtml(filename)}</span>` : '') +
      `<span class="code__language">${escapeHtml(CODE_LANGUAGES[language] ?? 'Text')}</span></div>`;
    const body =
      highlighted ??
      `<pre class="code__pre"><code class="language-${language}">${escapeHtml(code)}</code></pre>`;
    return `<figure class="code" data-language="${language}">${header}${body}</figure>`;
  },
  /** A fenced block: ```bash title="setup.sh" */
  markdown(node, ctx) {
    const language = codeLanguage(attrString(node, 'language'));
    const filename = attrString(node, 'filename').trim().slice(0, 200).replace(/"/g, '');
    const code = ctx.text(node);
    const fence = fenceFor(code, '`', 3);
    const info =
      (language === 'plaintext' ? '' : language) +
      (filename ? `${language === 'plaintext' ? 'text' : ''} title="${filename}"` : '');
    return `${fence}${info}\n${code}${code.endsWith('\n') || code === '' ? '' : '\n'}${fence}`;
  },
};
