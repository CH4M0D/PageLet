/**
 * Syntax highlighting with Shiki, shared by the server (at publish time) and
 * the editor (while typing), so code looks the same in both.
 *
 * Shiki normally colours tokens with inline style attributes, which the CSP
 * forbids. Instead it uses its "CSS variables" theme here, and each token's
 * variable name becomes a class (tok-keyword, tok-string…), coloured for
 * light and dark themes in content.css.
 *
 * Grammars are not bundled in: the caller supplies them, so the server can
 * load each one synchronously on first use and the editor can fetch them as
 * separate files. No Node APIs here; the editor bundles this file.
 */
import {
  createCssVariablesTheme,
  createHighlighterCoreSync,
  type HighlighterCore,
  type LanguageRegistration,
} from 'shiki/core';
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript';
import { codeLanguage } from './languages.js';

/** Our language id (see CODE_LANGUAGES) → Shiki grammar name, for languages that highlight. */
export const SHIKI_GRAMMARS: Readonly<Record<string, string>> = {
  bash: 'shellscript',
  shell: 'shellscript',
  powershell: 'powershell',
  python: 'python',
  c: 'c',
  cpp: 'cpp',
  csharp: 'csharp',
  java: 'java',
  javascript: 'javascript',
  typescript: 'typescript',
  go: 'go',
  rust: 'rust',
  php: 'php',
  ruby: 'ruby',
  sql: 'sql',
  asm: 'asm',
  html: 'html',
  css: 'css',
  json: 'json',
  yaml: 'yaml',
  toml: 'toml',
  xml: 'xml',
  markdown: 'markdown',
  diff: 'diff',
  dockerfile: 'docker',
  nginx: 'nginx',
  ini: 'ini',
};

export type Grammar = LanguageRegistration[];

export interface CodeToken {
  text: string;
  /** Space-separated tok-* classes, or '' for plain text. */
  className: string;
}

const THEME = createCssVariablesTheme({ name: 'pagelet', variablePrefix: '--shiki-' });
const VARIABLE = /^var\(--shiki-token-([a-z-]+)\)$/;
const FONT_STYLES: [number, string][] = [
  [1, 'tok-i'],
  [2, 'tok-b'],
  [4, 'tok-u'],
];

function tokenClass(color: string | undefined, fontStyle: number | undefined): string {
  const classes: string[] = [];
  const name = color ? VARIABLE.exec(color)?.[1] : undefined;
  if (name) classes.push(`tok-${name}`);
  for (const [bit, cls] of FONT_STYLES) if (fontStyle && fontStyle & bit) classes.push(cls);
  return classes.join(' ');
}

export interface CodeHighlighter {
  /** The Shiki grammar a language needs, or undefined if it isn't highlighted. */
  grammarFor(language: string): string | undefined;
  isLoaded(grammar: string): boolean;
  load(grammar: Grammar): void;
  /**
   * Tokens per line, or undefined when the language isn't highlighted or its
   * grammar isn't loaded yet. Adjacent tokens with the same classes are merged.
   */
  tokens(code: string, language: string): CodeToken[][] | undefined;
}

export function createCodeHighlighter(): CodeHighlighter {
  const core: HighlighterCore = createHighlighterCoreSync({
    themes: [THEME],
    langs: [],
    // Plain JavaScript regexes: no WebAssembly, less memory. "forgiving"
    // skips the rare pattern it can't translate instead of failing the block.
    engine: createJavaScriptRegexEngine({ forgiving: true }),
  });
  const loaded = new Set<string>();

  const grammarFor = (language: string): string | undefined => {
    const id = codeLanguage(language); // "py", "shellscript"… count too
    return Object.hasOwn(SHIKI_GRAMMARS, id) ? SHIKI_GRAMMARS[id] : undefined;
  };

  return {
    grammarFor,
    isLoaded: (grammar) => loaded.has(grammar),
    load(grammar) {
      core.loadLanguageSync(...grammar);
      for (const lang of grammar) loaded.add(lang.name);
    },
    tokens(code, language) {
      const grammar = grammarFor(language);
      if (!grammar || !loaded.has(grammar)) return undefined;
      const lines = core.codeToTokensBase(code, { lang: grammar, theme: THEME.name ?? '' });
      return lines.map((line) => {
        const merged: CodeToken[] = [];
        for (const token of line) {
          const className = tokenClass(token.color, token.fontStyle);
          const last = merged.at(-1);
          if (last?.className === className) last.text += token.content;
          else merged.push({ text: token.content, className });
        }
        return merged;
      });
    },
  };
}
