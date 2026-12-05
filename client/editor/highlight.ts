/**
 * Colours code blocks while you type, with the same highlighter and classes
 * the published page uses (src/content/highlight.ts).
 *
 * Each grammar is a separate file, downloaded the first time a block uses
 * its language; the block is plain until then. Unchanged blocks reuse their
 * tokens, so typing in one block doesn't re-highlight the others.
 */
import { Extension } from '@tiptap/core';
import type { Node as PmNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet, type EditorView } from '@tiptap/pm/view';
import {
  createCodeHighlighter,
  type CodeToken,
  type Grammar,
} from '../../src/content/highlight.js';

type GrammarModule = Promise<{ default: Grammar }>;

/** Shiki grammar name → its file. Must cover every value in SHIKI_GRAMMARS. */
const GRAMMAR_FILES: Record<string, () => GrammarModule> = {
  shellscript: () => import('@shikijs/langs/shellscript'),
  powershell: () => import('@shikijs/langs/powershell'),
  python: () => import('@shikijs/langs/python'),
  c: () => import('@shikijs/langs/c'),
  cpp: () => import('@shikijs/langs/cpp'),
  csharp: () => import('@shikijs/langs/csharp'),
  java: () => import('@shikijs/langs/java'),
  javascript: () => import('@shikijs/langs/javascript'),
  typescript: () => import('@shikijs/langs/typescript'),
  go: () => import('@shikijs/langs/go'),
  rust: () => import('@shikijs/langs/rust'),
  php: () => import('@shikijs/langs/php'),
  ruby: () => import('@shikijs/langs/ruby'),
  sql: () => import('@shikijs/langs/sql'),
  asm: () => import('@shikijs/langs/asm'),
  html: () => import('@shikijs/langs/html'),
  css: () => import('@shikijs/langs/css'),
  json: () => import('@shikijs/langs/json'),
  yaml: () => import('@shikijs/langs/yaml'),
  toml: () => import('@shikijs/langs/toml'),
  xml: () => import('@shikijs/langs/xml'),
  markdown: () => import('@shikijs/langs/markdown'),
  diff: () => import('@shikijs/langs/diff'),
  docker: () => import('@shikijs/langs/docker'),
  nginx: () => import('@shikijs/langs/nginx'),
  ini: () => import('@shikijs/langs/ini'),
};

const key = new PluginKey<DecorationSet>('codeHighlight');
const CACHE_SIZE = 200;

export const CodeHighlight = Extension.create({
  name: 'codeHighlight',

  addProseMirrorPlugins() {
    const highlighter = createCodeHighlighter();
    const requested = new Set<string>();
    const cache = new Map<string, CodeToken[][] | undefined>();
    let view: EditorView | undefined;

    /** Starts downloading a grammar; when it arrives, redraws the colours. */
    const request = (grammar: string): void => {
      const file = GRAMMAR_FILES[grammar];
      if (requested.has(grammar) || !file) return;
      requested.add(grammar);
      file()
        .then((module) => {
          highlighter.load(module.default);
          cache.clear();
          if (view && !view.isDestroyed) view.dispatch(view.state.tr.setMeta(key, 'loaded'));
        })
        .catch(() => {
          requested.delete(grammar); // Offline for a moment: try again on the next edit.
        });
    };

    const tokensFor = (code: string, language: string): CodeToken[][] | undefined => {
      const grammar = highlighter.grammarFor(language);
      if (!grammar) return undefined;
      if (!highlighter.isLoaded(grammar)) {
        request(grammar);
        return undefined;
      }
      const id = `${language}\u0000${code}`;
      if (cache.has(id)) return cache.get(id);
      const tokens = highlighter.tokens(code, language);
      if (cache.size >= CACHE_SIZE) cache.clear();
      cache.set(id, tokens);
      return tokens;
    };

    const decorate = (doc: PmNode): DecorationSet => {
      const decorations: Decoration[] = [];
      doc.descendants((node, pos) => {
        if (node.type.name !== 'codeBlock') return true;
        const lines = tokensFor(node.textContent, String(node.attrs.language ?? ''));
        let from = pos + 1;
        for (const line of lines ?? []) {
          for (const token of line) {
            const to = from + token.text.length;
            if (token.className)
              decorations.push(Decoration.inline(from, to, { class: token.className }));
            from = to;
          }
          from += 1; // the line break
        }
        return false;
      });
      return DecorationSet.create(doc, decorations);
    };

    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_, state) => decorate(state.doc),
          apply: (tr, old) =>
            tr.docChanged || tr.getMeta(key) ? decorate(tr.doc) : old.map(tr.mapping, tr.doc),
        },
        props: {
          decorations: (state) => key.getState(state),
        },
        view(editorView) {
          view = editorView;
          return {};
        },
      }),
    ];
  },
});
