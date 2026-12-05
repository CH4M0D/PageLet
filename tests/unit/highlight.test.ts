import { describe, expect, it } from 'vitest';
import { CODE_LANGUAGES } from '../../src/content/blocks/code-block.js';
import { SHIKI_GRAMMARS } from '../../src/content/highlight.js';
import { serverHighlighter } from '../../src/content/highlight.server.js';
import { codeLanguage } from '../../src/content/languages.js';

const highlight = serverHighlighter();

describe('code highlighting', () => {
  it('colours tokens with classes, never inline styles', () => {
    const html = highlight('const answer = 42; // the answer', 'javascript') ?? '';
    expect(html).toMatch(/^<pre class="code__pre"><code class="language-javascript">/);
    expect(html).toContain('<span class="tok-keyword">const</span>');
    expect(html).toContain('<span class="tok-constant">42</span>');
    expect(html).toContain('<span class="tok-comment');
    expect(html).not.toContain('style=');
  });

  it('escapes the code', () => {
    const html = highlight('const s = "<script>alert(1)</script>";', 'javascript') ?? '';
    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('keeps line breaks and every character', () => {
    const code = 'def f(x):\n    return x * 2\n\nprint(f(2))';
    const html = highlight(code, 'python') ?? '';
    const text = html
      .replace(/<[^>]+>/g, '')
      .replaceAll('&quot;', '"')
      .replaceAll('&#39;', "'");
    expect(text).toBe(code);
  });

  it('understands other names for the same language', () => {
    expect(codeLanguage('shellscript')).toBe('bash'); // VS Code
    expect(codeLanguage('py')).toBe('python'); // Markdown fences
    expect(codeLanguage('TypeScriptReact')).toBe('typescript');
    expect(codeLanguage('klingon')).toBe('plaintext');
    expect(codeLanguage(undefined)).toBe('plaintext');
    expect(highlight('echo hi', 'shellscript')).toContain('class="language-bash"');
  });

  it('leaves plain text and unknown languages to the plain renderer', () => {
    expect(highlight('x', 'plaintext')).toBeUndefined();
    expect(highlight('x', 'klingon')).toBeUndefined();
  });

  it('has a grammar for every language in the picker except plain text', () => {
    const missing = Object.keys(CODE_LANGUAGES).filter(
      (id) => id !== 'plaintext' && !Object.hasOwn(SHIKI_GRAMMARS, id),
    );
    expect(missing).toEqual([]);
  });
});
