/**
 * Translations for every user-facing string.
 *
 * Messages live in locales/<code>.json as nested objects. Keys are written as
 * dotted paths ("errors.notFound.title") and are type-checked against en.json,
 * so a typo is a compile error rather than a blank label.
 *
 * Message syntax is deliberately tiny:
 *   - `{name}` is replaced by params.name
 *   - an object with `one`/`other` (etc.) picks a plural form using params.count
 *
 * To add a language, see docs/dev/adding-a-translation.md.
 */
import en from './locales/en.json' with { type: 'json' };

type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

/** Dotted paths to every leaf message (a string or a plural object) in T. */
type Leaves<T> = {
  [K in keyof T & string]: T[K] extends string | PluralForms ? K : `${K}.${Leaves<T[K]>}`;
}[keyof T & string];

export type MessageKey = Leaves<typeof en>;
export type MessageParams = Readonly<Record<string, string | number>>;
export type Translate = (key: MessageKey, params?: MessageParams) => string;

interface MessageTree {
  [key: string]: string | MessageTree;
}

const LOCALES = { en } satisfies Record<string, MessageTree>;

export type Locale = keyof typeof LOCALES;
export const DEFAULT_LOCALE: Locale = 'en';
export const SUPPORTED_LOCALES = Object.keys(LOCALES) as Locale[];

export function isLocale(value: string): value is Locale {
  return Object.hasOwn(LOCALES, value);
}

function lookup(tree: MessageTree, key: string): string | MessageTree | undefined {
  let node: string | MessageTree | undefined = tree;
  for (const part of key.split('.')) {
    if (node === undefined || typeof node === 'string') return undefined;
    node = node[part];
  }
  return node;
}

function interpolate(template: string, params: MessageParams | undefined): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

export function createTranslator(locale: Locale): Translate {
  const plurals = new Intl.PluralRules(locale);

  const resolve = (tree: MessageTree, key: string, params?: MessageParams): string | undefined => {
    const node = lookup(tree, key);
    if (typeof node === 'string') return interpolate(node, params);
    if (node && typeof node.other === 'string') {
      const count = Number(params?.count ?? 0);
      const form = node[plurals.select(count)];
      return interpolate(typeof form === 'string' ? form : node.other, params);
    }
    return undefined;
  };

  // Missing translations fall back to English, then to the key itself, so a
  // half-translated locale is still usable.
  return (key, params) =>
    resolve(LOCALES[locale], key, params) ?? resolve(LOCALES.en, key, params) ?? key;
}
