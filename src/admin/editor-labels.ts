/**
 * The editor's words, in the site's language, for the browser script.
 *
 * Every message under "editor." in en.json is sent as a flat object keyed
 * by its path without the prefix (e.g. "toolbar.bold"), so adding a label
 * to en.json is all it takes to use it in the editor.
 */
import en from '../i18n/locales/en.json' with { type: 'json' };
import type { MessageKey, Translate } from '../i18n/index.js';

function leafPaths(tree: object, prefix: string): string[] {
  return Object.entries(tree).flatMap(([key, value]: [string, unknown]) =>
    typeof value === 'string'
      ? [`${prefix}${key}`]
      : typeof value === 'object' && value !== null
        ? leafPaths(value, `${prefix}${key}.`)
        : [],
  );
}

const EDITOR_KEYS = leafPaths(en.editor, '');

export function editorLabels(t: Translate): Record<string, string> {
  // The paths come from en.json itself, so each one is a valid message key.
  return Object.fromEntries(EDITOR_KEYS.map((key) => [key, t(`editor.${key}` as MessageKey)]));
}
