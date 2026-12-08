# Adding a block

A block exists in four places that must agree on its **node name** and
**attribute names**: the renderer (what readers get), the editor (what
writers use), Markdown export and import, and the styles. The renderer's
allow-list is the source of truth: a node type it doesn't know is never
published.

We'll use a made-up **"keyboard key"** block as the example.

## 1. The renderer

Add a `BlockSpec` in `src/content/blocks/` (a new file, or next to similar
blocks):

```ts
import { escapeHtml } from '../../shared/html.js';
import { attrString, type BlockSpec } from '../types.js';

export const keys: BlockSpec = {
  type: 'keys',
  block: true,
  render: (node) => `<p class="keys"><kbd>${escapeHtml(attrString(node, 'combo'))}</kbd></p>`,
  markdown: (node) => `<kbd>${attrString(node, 'combo')}</kbd>`,
};
```

Rules:

- **Escape everything** that came from the document (`escapeHtml`). Never
  build HTML from attributes without it.
- Read attributes with `attrString` (or check types yourself) and fall back
  to a safe default for anything unexpected.
- Use `ctx.children(node)` to render child nodes; never render raw HTML from
  the document.
- Links and image addresses must go through the helpers in
  `src/content/urls.ts`, which refuse `javascript:` and similar.

Then add it to `BLOCKS` in `src/content/blocks/index.ts`.

## 2. Tests

In `tests/unit/render.test.ts`, check the normal output, odd attributes,
and an XSS attempt (`<script>` in an attribute must come out escaped). If
it has a Markdown form, add a round-trip case to
`tests/unit/markdown.test.ts`.

## 3. The editor

- **Node:** Tiptap ships many nodes; for anything else, define one in
  `client/editor/nodes.ts` with `Node.create({ name: 'keys', ... })`. Its
  `name` and attribute names must match the renderer exactly.
- **Schema:** add it to the list in `client/editor/extensions.ts`. Only
  what's listed there can exist in the editor.
- **Menu:** add an item to `client/editor/blocks.ts` (id, label, search
  keywords, icon, and the command that inserts it). It then appears in the
  `/` menu and the **+ Add block** menu.
- **Label:** add `editor.blocks.keys` to `src/i18n/locales/en.json`. Labels
  under `editor.` reach the browser automatically.

## 4. Styles

Style the published block in `client/styles/content.css` (used by both the
public site and the editor, so they look the same). Use the colour tokens
from `tokens.css` and logical properties (`padding-inline`, not
`padding-left`). Check it in light and dark mode.

## 5. Markdown import (optional)

If there's a natural Markdown form, teach `src/content/markdown-import.ts`
to read what `markdown()` writes, so export → import gives the same page.

## Check

```bash
npm run typecheck && npm run lint && npm test && npm run test:e2e
```

Then try it for real with `npm run dev`: add the block, publish, and look at
the page.
