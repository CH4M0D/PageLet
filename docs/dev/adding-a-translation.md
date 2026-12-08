# Adding a translation

Every word PageLet shows (admin, public site, emails, error pages, and the
labels written into pages like "Tip" and "Warning") comes from
`src/i18n/locales/en.json`. Adding a language means translating that file.

## 1. Copy the English file

```bash
cp src/i18n/locales/en.json src/i18n/locales/de.json
```

Use the language's [BCP 47 code](https://www.iana.org/assignments/language-subtag-registry):
`de`, `fr`, `pt-BR`, `zh-Hans`.

## 2. Translate the values

Translate the text on the right; never the keys on the left. Keep:

- `{placeholders}` exactly as they are: `"Updated to PageLet {version}."`
  becomes `"Auf PageLet {version} aktualisiert."`.
- Plural objects: English has `one` and `other`; your language may need
  `zero`, `two`, `few` or `many` as well. The right form is chosen with the
  browser-standard
  [plural rules](https://www.unicode.org/cldr/charts/latest/supplemental/language_plural_rules.html)
  for your language:

  ```json
  "pageCount": { "one": "{count} Seite", "other": "{count} Seiten" }
  ```

- Commands and file paths (`sudo pagelet update`, `/opt/pagelet`) unchanged.

Missing messages fall back to English, so a partial translation still
works. That makes it easy to start small and fill in the rest later.

The tone matters: plain, friendly, short sentences, no jargon. The English
file is a good guide.

## 3. Register it

In `src/i18n/index.ts`, import the file and add it to `LOCALES`:

```ts
import de from './locales/de.json' with { type: 'json' };

const LOCALES = { en, de } satisfies Record<string, MessageTree>;
```

and give the language its own name in **both** files, under `language`:

```json
"language": { "en": "English", "de": "Deutsch" }
```

It now appears in the setup wizard and under **Settings → Language**.

## 4. Check

```bash
npm run typecheck && npm test
npm run dev
```

Switch the site to your language in Settings and look around: the admin,
the public site, the editor, an error page (`/does-not-exist`) and the
emails (invite someone). Long words can break layouts, so look at narrow
screens too.

## Right-to-left languages

The CSS uses logical properties throughout, so layouts mirror correctly.
The layouts in `src/views/layouts/` still need a `dir="rtl"` attribute on
`<html>` for languages like Arabic or Hebrew. Please include that in the
same pull request.
