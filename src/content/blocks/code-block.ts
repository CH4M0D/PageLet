/**
 * Code blocks with a language label and an optional file name.
 *
 * Only languages from the list below are accepted (anything else shows as
 * plain text), so the language can safely become a CSS class. Highlighting
 * is pluggable: without a highlighter the code is shown escaped and plain.
 */
import { escapeHtml } from '../../shared/html.js';
import { attrString, type BlockSpec } from '../types.js';

/** Language id → label shown on the block. Keep in sync with the editor's picker. */
export const CODE_LANGUAGES: Readonly<Record<string, string>> = {
  plaintext: 'Text',
  bash: 'Bash',
  shell: 'Shell',
  powershell: 'PowerShell',
  python: 'Python',
  c: 'C',
  cpp: 'C++',
  csharp: 'C#',
  java: 'Java',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  go: 'Go',
  rust: 'Rust',
  php: 'PHP',
  ruby: 'Ruby',
  sql: 'SQL',
  asm: 'Assembly',
  html: 'HTML',
  css: 'CSS',
  json: 'JSON',
  yaml: 'YAML',
  toml: 'TOML',
  xml: 'XML',
  markdown: 'Markdown',
  diff: 'Diff',
  dockerfile: 'Dockerfile',
  nginx: 'Nginx',
  ini: 'INI',
};

export function codeLanguage(value: string): string {
  return Object.hasOwn(CODE_LANGUAGES, value) ? value : 'plaintext';
}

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
};
