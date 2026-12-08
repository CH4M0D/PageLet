# Architecture

PageLet is one Node.js process (Fastify) with a SQLite database and a folder
of images, in one Docker container, with Caddy in front for HTTPS. Pages are
rendered on the server; the browser code is small and only adds to pages
that already work.

```text
Browser ──HTTPS──▶ Caddy ──HTTP──▶ PageLet (Fastify, port 3000)
                                     ├─ SQLite  /data/pagelet.db
                                     ├─ images  /data/media
                                     └─ backups /backups
```

## Stack

| Part              | Choice                                   | Why                                                    |
| ----------------- | ---------------------------------------- | ------------------------------------------------------ |
| Server            | Node.js 24, TypeScript, Fastify          | Fast, small, well-typed plugins                        |
| Database          | SQLite (better-sqlite3), FTS5 for search | One file, no database server to run, easy backups      |
| Templates         | Eta                                      | Plain HTML with escaping by default                    |
| Validation        | Zod                                      | Every input and every env variable is checked          |
| Editor            | Tiptap 3 (ProseMirror)                   | Block editing that stores structured JSON              |
| Images            | sharp                                    | Re-encodes and resizes every upload                    |
| Code highlighting | Shiki                                    | Highlighted once, when a page is published             |
| Browser code      | TypeScript bundled with esbuild          | No framework: small pages that work without JavaScript |
| Tests             | Vitest, Playwright                       | Unit, HTTP-level integration, real browser             |

## The folders

```text
src/
  server.ts       process entry: pending restore, migrations (backup first), listen, jobs
  app.ts          builds the app from its parts: the map of the whole server
  config.ts       env variables, validated with Zod
  db/             connection, migration runner, migrations/*.sql (forward-only)
  modules/<name>/ one folder per feature: routes, service, repository, schemas
  content/        the document model: allow-list of blocks, renderer, Markdown
  web/            public site routes (thin)
  admin/          admin shell and dashboard (thin)
  views/          Eta templates: layouts, partials, admin, web, setup
  i18n/           every user-facing string (locales/en.json)
  jobs/           scheduler: backups, scheduled publishing, update check
  shared/         small helpers: errors, CSRF, slugs, time, uploads…
  bin/            scripts run inside the container by the pagelet command
client/           browser code (editor, admin, public) and CSS
cli/pagelet       the host command (bash)
install.sh        the installer (bash)
deploy/           docker-compose.yml, Caddyfile, .env.example
tests/            unit/, integration/, e2e/
```

## A request's path

A feature module looks like this (for example `modules/spaces/`):

- `spaces.routes.ts`: parses input with the Zod schemas in
  `spaces.schemas.ts`, calls the service, then renders a template or returns
  JSON. No SQL and no business rules.
- `spaces.service.ts`: the rules (who may do what, what happens to child
  pages, redirects). Created by `createSpacesService({ ...deps })`, so tests
  can pass in a test database or fakes.
- `spaces.repository.ts`: the only place with SQL. Every query uses
  parameters.

Errors are thrown as `AppError` (`shared/errors.ts`) with a message key. One
error handler turns them into a friendly HTML page or JSON, in the site's
language.

## Content: from editor to reader

1. The editor (Tiptap) produces a JSON document. Autosave sends it to
   `PUT /admin/api/pages/:id/draft`.
2. `content/schema.ts` cleans it: anything not shaped like a node is dropped,
   and depth and size are capped.
3. **Publishing** renders it once with `content/render.ts`. Each node type
   must be in the allow-list (`content/blocks/index.ts`); unknown types are
   never rendered. Text is escaped, links and image addresses are checked,
   code is highlighted with Shiki. The result (HTML, table of contents,
   plain text for search, reading time) is stored with the page.
4. Readers get the stored HTML. Drafts, scheduled pages and private spaces
   are filtered in one place, `web/public.service.ts`, which search, tags,
   the sitemap and the feed all use.

## Security, briefly

- Sessions: random token in an HttpOnly, SameSite=Lax cookie; only its hash
  is stored. Each session has its own CSRF token, checked on every change.
- Passwords: Argon2id. Per-account lockout plus per-IP rate limits.
- A strict Content-Security-Policy: no inline scripts or styles, nothing
  loaded from other sites.
- Uploads are checked by their bytes, never trusted by name, and re-encoded.
  SVG is refused.
- The container runs as an unprivileged user with a read-only root
  filesystem; only Caddy is reachable from outside.

## Background jobs

`jobs/scheduler.ts` runs inside the app: daily backups, publishing scheduled
pages, the daily update check and statistics clean-up. There's no separate
worker process.

## Updates and restores

The app never restarts itself. Restores are written to a "pending" file and
applied by `server.ts` on the next start. **Update now** writes a request
file that a small systemd unit on the host (installed by
`pagelet install-updater`) picks up and turns into `pagelet update`, which
makes a backup, swaps the image, waits for `/healthz` and rolls back if needed.
