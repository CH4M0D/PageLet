# Project: open-source, self-hosted docs CMS (easy to install for anyone)

> **Fill these in before starting:**
> - Project name: `[PROJECT NAME]`. In this spec, `docsite` is a placeholder for the project name, the CLI command and the Docker image name. Replace it everywhere.
> - GitHub repo: `[github-username]/[repo-name]`
> - License: **MIT** (change before the first release if you prefer AGPL-3.0)

## 1. Your role and how to work

You are a senior full-stack engineer and open-source maintainer. You are building a production-quality, well-documented open-source project that **anyone can install on their own VPS, including people who are not technical**. The code must be clean, typed, tested and easy for contributors to understand. **No spaghetti code.**

Work in the phases in section 15. **Do Phase 0 first and wait for my approval before writing code.** After every later phase:
1. run typecheck, lint and tests, and fix failures
2. commit using Conventional Commits (`feat:`, `fix:`, `docs:`…)
3. give me a short summary (what was built, how to try it, decisions I need to make)

Then continue unless a decision is needed. If anything is unclear or conflicting, ask instead of guessing. Don't add features outside this spec without asking.

## 2. What we are building

A documentation-style website platform (similar in *functionality* to GitBook) for publishing:
- tutorials
- tech guides
- knowledge bases
- CTF walkthroughs/writeups

It has:
- a fast public reading site
- a private admin panel with a block editor

**Two equally important goals:**
1. **Great product:** pleasant to write in, pleasant to read.
2. **Effortless self-hosting:** a non-technical person with a fresh VPS and a domain name must get a working HTTPS site by pasting **one command** and answering a few simple questions. After that, **everything is done in the browser**: setup, users, appearance, backups, update notices. They should never need to edit a config file, write SQL or run Node commands.

**Minimum server:** 1 vCPU, 1 GB RAM (2 GB recommended), 10 GB disk, Ubuntu 22.04/24.04 or Debian 12, on **amd64 and arm64**. Target **under 150 MB RAM** for the app in normal use.

**Branding rule:** copy GitBook's *features and usability* only, never its brand. No GitBook name, logo, icons, colors, illustrations, text or assets. The project has its own identity (section 10).

## 3. Tech stack (use exactly this unless you ask first)

| Area | Choice |
|---|---|
| Runtime | Node.js 22 LTS, TypeScript `strict` (no `any`) |
| Web server | Fastify 5 + `@fastify/static`, `@fastify/view` (Eta), `@fastify/cookie`, `@fastify/multipart`, `@fastify/rate-limit`, `@fastify/helmet`, `@fastify/formbody` |
| Database | SQLite via `better-sqlite3` (WAL mode, foreign keys ON), FTS5 for search. **No separate database server**, so installation stays simple and a backup is just files. |
| Migrations | Numbered `.sql` files + small runner. Migrations run **automatically on startup**, after an automatic backup. |
| Validation | Zod on every request body, query and param, and on env config |
| Passwords | `@node-rs/argon2` (argon2id) |
| Editor | Tiptap (ProseMirror) in the admin only, bundled with esbuild; MIT-licensed extensions only |
| Code highlighting | Shiki, server-side at publish time |
| Images | `sharp` (resize, WebP, strip EXIF) |
| Email (optional) | `nodemailer` with SMTP settings entered in the admin UI. The app must work fully without email. |
| Reverse proxy / HTTPS | Caddy (automatic Let's Encrypt certificates) |
| Packaging | Docker image published to GitHub Container Registry (multi-arch amd64 + arm64). Users **pull** a prebuilt image and never build anything. |
| Tests | Vitest; `fastify.inject` for HTTP; Playwright for a small end-to-end smoke suite |
| Quality | ESLint (typescript-eslint), Prettier |
| Public JS | Plain TypeScript + esbuild; no React/Vue on the public site; < 20 KB gzipped |

Do NOT use: Next.js, Nuxt, an ORM, MongoDB, Redis, Postgres, external SaaS services, telemetry or tracking of any kind. Self-host all fonts.

## 4. Architecture rules (anti-spaghetti)

Feature-based, layered structure:

```
src/
  server.ts  app.ts  config.ts
  db/            connection.ts  migrate.ts  migrations/*.sql
  modules/
    auth/        *.routes.ts  *.service.ts  *.repository.ts  *.schemas.ts
    setup/       first-run setup wizard
    spaces/  pages/  revisions/  tags/  media/  search/
    users/  settings/  appearance/  backups/  system/   (version, health, update check)
    mail/        optional email sending
  content/       schema.ts (allow-list)  render.ts  toc.ts  plaintext.ts  markdown.ts
  i18n/          locales/en.json  index.ts
  web/           public routes (thin)
  admin/         admin routes (thin)
  views/         layouts/ partials/ public/ admin/ setup/
  shared/        errors.ts  slug.ts  csrf.ts  time.ts  types.ts
client/
  public/  admin/  styles/ (tokens.css, base.css, content.css, public.css, admin.css)
cli/             the `docsite` host command (bash) used by the installer
install.sh       one-command installer
deploy/          docker-compose.yml  Caddyfile  .env.example
scripts/         seed.ts  dev helpers
tests/           unit/  integration/  e2e/
docs/            user documentation (Markdown)
.github/         workflows/  ISSUE_TEMPLATE/  PULL_REQUEST_TEMPLATE.md  dependabot.yml
```

Rules:
- **Routes:** validate input → call a service → respond. No SQL or business logic.
- **Services:** all business logic. Dependencies come in through factory functions, so services are testable.
- **Repositories:** the only place SQL lives; parameterized queries only.
- **Templates:** display only.
- **Errors:** one central error handler using a typed `AppError`. It shows a friendly HTML page or JSON depending on the request.
- **UI text:** all user-facing strings go through `i18n` (English first). CSS uses logical properties (`margin-inline-start`, etc.) so right-to-left languages like Arabic can be added later without rewrites.
- **Files:** keep them focused (aim < 300 lines). No duplicated logic. Configuration only from env vars validated with Zod.
- **Comments:** comment the *why*, not the *what*. Every module gets a short header comment explaining its purpose, written for new contributors.

## 5. Data model

Improve this if needed, but explain why:

- **users**: id, email (unique), name, password_hash, role (`owner` | `admin` | `editor`), created_at, updated_at, last_login_at
- **sessions**: id, token_hash (SHA-256), user_id, csrf_token, expires_at, created_at, ip, user_agent
- **invites**: id, email, role, token_hash, expires_at, created_by, used_at
- **password_resets**: id, user_id, token_hash, expires_at, used_at
- **spaces**: id, title, slug (unique), description, icon, position, visibility (`public` | `private`), created_at, updated_at
- **pages**: id, space_id, parent_id (nullable), title, slug (unique per parent), description, position, status (`draft` | `published`), publish_at (nullable), draft_json, published_json, published_html, toc_json, plain_text, reading_minutes, created_by, updated_by, created_at, updated_at, published_at
- **page_revisions**: id, page_id, title, content_json, created_by, created_at (keep the last 50 per page)
- **tags**, **page_tags**
- **media**: id, filename, original_name, mime, size, width, height, alt, uploaded_by, created_at
- **settings**: key, value (site identity, appearance, SMTP, feature toggles)
- **backups**: id, filename, size, kind (`auto` | `manual` | `pre-migration`), created_at
- **pages_fts**: FTS5 over title, description, plain_text, synced with triggers

**Draft vs published:** the editor saves to `draft_json`. **Publish** renders the draft (Shiki, TOC, plain text), stores `published_html`/`published_json` and creates a revision. Readers only ever see published content.

## 6. Installation experience (the most important section for non-technical users)

### 6.1 One-command installer

The README's very first instruction is:

```bash
curl -fsSL https://raw.githubusercontent.com/[github-username]/[repo-name]/main/install.sh | sudo bash
```

`install.sh` requirements:

**Friendly, plain-English output:**
- coloured ✓ / ✗ steps, no walls of logs
- every error says what went wrong **and exactly what to do about it**

**Pre-flight checks:**
- supported OS and architecture, running as root/sudo
- RAM, disk space, ports 80/443 free, internet access
- if RAM < 2 GB and there is no swap, offer to create a 2 GB swap file (default yes)

**Installs Docker** (official method) only if it is missing.

**Asks a few questions** with sensible defaults:
1. Domain name (e.g. `docs.example.com`). It may be left empty to use the server IP over HTTP for testing, with a clear warning.
2. Email address (for HTTPS certificate notices).
3. Enable firewall (allow SSH, HTTP, HTTPS)? (default yes)
4. Enable daily automatic backups? (default yes)

**Checks DNS:** if the domain doesn't point to this server's IP, explain how to fix it (with an example A record) and offer to wait and re-check.

**Sets up everything:**
- generates all secrets randomly
- writes files to `/opt/docsite/` (`docker-compose.yml`, `.env`, `Caddyfile`, `data/`, `backups/`)
- pulls the prebuilt images and starts them
- waits for the health check

**Finishes with a clear box:**
- the site URL
- a one-time **setup link** (`https://domain/setup?token=…`) to open in the browser
- where data and backups live
- the 3 most useful `docsite` commands

**Is idempotent:** safe to run again. If the site is already installed, offer repair, reconfigure or update.

**Supports non-interactive flags** for advanced users and automation: `--domain`, `--email`, `--yes`, `--no-firewall`, `--version`.

**Is tested** with ShellCheck in CI, plus a CI job that runs the installer in a fresh Ubuntu container/VM.

### 6.2 `docsite` command (installed to `/usr/local/bin`)

A small bash helper so users never touch Docker directly:

| Command | What it does |
|---|---|
| `docsite status` | Is it running, version, URL, disk usage, last backup |
| `docsite update` | Backup → pull new image → restart → health check → **automatic rollback** if unhealthy |
| `docsite backup` / `docsite restore <file>` | Manual backup / restore (restore asks for confirmation) |
| `docsite logs` | Recent logs, human-readable |
| `docsite reset-password <email>` | Recovery when locked out and no email is configured |
| `docsite domain <new-domain>` | Change the domain and HTTPS |
| `docsite restart` / `docsite stop` / `docsite start` | |
| `docsite uninstall` | Removes the app; **keeps data** unless `--delete-data` is given with confirmation |
| `docsite help` | Plain-English help |

### 6.3 First-run setup wizard (in the browser)

On the first visit, all routes redirect to `/setup`, which requires the one-time token from the installer, so nobody else can claim a fresh install. Steps:

1. **Welcome:** site name, short description, language.
2. **Your account:** name, email, password (with a strength meter).
3. **Starter content:** choose *Empty*, *Example documentation* or *Example tutorials & CTF writeups*.
4. **Look:** pick an accent color and default theme (light / dark / system), with a live preview.
5. **Done:** a link to the admin dashboard with a short "next steps" checklist.

The wizard can't be reopened once complete.

### 6.4 Other ways to run it (document them, keep them simple)

- `docker compose` by hand (for people who already have a server set up)
- local development (`npm install && npm run dev`)
- running behind an existing reverse proxy (Nginx, Traefik, Cloudflare Tunnel): document the env var that disables the bundled Caddy

## 7. Public site features

- **Layout:** top bar (logo/name, space tabs, search, theme toggle) | left sidebar (nested, collapsible page tree, current page highlighted) | content | right "On this page" TOC that highlights the current section while scrolling.
- **URLs:** `/`, `/<space>`, `/<space>/<parent>/<page>`, `/tags/<tag>`, `/search?q=`.
- **Home page:** spaces and the latest pages.
- **Page view:** breadcrumbs, title, description, tags, updated date, reading time, prev/next links.
- **Headings:** anchor links with "copy link". **Code blocks:** language label, optional filename, copy button, theme-aware highlighting.
- **Search:** `Ctrl/Cmd + K` modal with instant results, highlighted snippets and keyboard navigation; full results page fallback.
- **Themes:** light / dark / system, saved in localStorage, with no flash of the wrong theme.
- **Mobile:** drawer sidebar and collapsible TOC; fully usable at 360 px.
- **SEO:** titles, descriptions, canonical URLs, Open Graph, `sitemap.xml`, `robots.txt`, `feed.xml` (RSS). Option to hide the whole site from search engines.
- **Privacy:** drafts, future-scheduled pages and private spaces never appear anywhere public (pages, sidebar, search, sitemap, RSS, prev/next).
- **Polish:** friendly 404, print-friendly CSS, and an optional "Powered by [PROJECT NAME]" footer link (can be turned off).

## 8. Admin panel features

All admin features live under `/admin` and are designed so a non-technical person can use them without reading docs.

- **Login / logout / forgot password:** the password reset email is sent if SMTP is configured; otherwise the page explains how to use `docsite reset-password`.
- **Dashboard:**
  - content stats, recent edits, scheduled pages
  - a **"Getting started" checklist** until done (create a space, write a page, set logo, invite a user, check backups)
  - **system notices** (update available, backups failing, low disk)
- **Spaces:** create, rename, reorder, icon, description, visibility, delete (with confirmation).
- **Page tree:**
  - add page / sub-page, rename, delete
  - **drag and drop** to reorder and nest, with a keyboard-accessible fallback
  - status badges (draft / published / scheduled / unpublished changes)
- **Page editor:**
  - title, auto slug (editable), description, tags
  - block editor (section 9)
  - autosave + `Ctrl/Cmd + S` with "Saving… / Saved" state and an unsaved-changes warning
  - **Publish / Unpublish / Schedule / Preview**
  - **History** with view + restore
  - **Export / import Markdown**
- **Media library:** upload, drag-drop, paste; grid, search, alt text, copy URL, delete (warn if in use); storage usage shown.
- **Users:** invite by email or by **copyable invite link** (works without SMTP); roles owner/admin/editor; remove users; reset passwords.
- **Appearance** (no code needed):
  - logo, favicon, site name
  - **accent color picker** (automatically checks contrast and derives the dark-theme variant)
  - choice of 3–4 bundled font pairings, default theme
  - homepage layout options
  - footer text and links
  - an "Advanced: custom CSS" box
  - live preview before saving
- **Settings:**
  - general (name, description, language, timezone)
  - SEO (hide from search engines)
  - email/SMTP with a **"Send test email"** button
  - a privacy note stating that the app has no tracking or analytics built in
- **Backups:** list backups, **Create backup now**, **Download**, restore (owner only, with a strong confirmation), automatic backup schedule and retention, last result shown clearly.
- **Import / export:**
  - **Export everything** as a `.zip` (Markdown files in folders + media + `site.json`)
  - **Import** that zip into a new install, so people are never locked in
- **System** (owner only):
  - version, **update available** notice (checks GitHub Releases once a day, can be disabled; shows the changelog and tells the user to run `docsite update`)
  - health, DB size, disk usage, app memory use
- **Account:** name, email, password, active sessions with "sign out everywhere".

## 9. Block editor (Tiptap)

- **Slash menu** (`/`) with fuzzy filter and keyboard navigation.
- **Markdown shortcuts** (`#`, `-`, `1.`, `[ ]`, `>`, ``` ``` ```, `---`, `**`, `` ` ``).
- **Floating toolbar** on selection (bold, italic, strike, inline code, link, highlight).
- **Drag handle** (MIT option only, otherwise move up/down controls).

Blocks:
- paragraph, H2–H4, bullet / numbered / task lists, quote, divider
- **code block:** language selector (bash, python, c, javascript, typescript, go, rust, php, sql, powershell, asm, json, yaml, diff, plaintext, …), optional filename, Tab indents
- **callout:** info, tip, warning, danger
- **expandable / spoiler block**, closed by default (hints, solutions, flags)
- **image:** upload/paste/drag, alt, caption, width normal / wide / full
- **table:** rows/columns, header row
- **links:** internal page picker + external URLs

Content is stored as Tiptap JSON. The server renderer (`src/content/render.ts`):
- renders allow-listed nodes/marks only
- escapes all text
- allows only `http:`, `https:`, `mailto:` and relative URLs
- never outputs raw user HTML

Document in `docs/` how to add a new block type. It should touch only a few clearly listed files.

## 10. Design and visual identity

**Audience:** developers, students and security learners reading long technical content, often at night. Priorities: readability, calm focus, excellent code blocks, clear hierarchy. The admin must feel friendly and obvious to non-technical users.

In Phase 0, propose:
- light and dark color tokens (4–6 named colors each + semantic callout colors), all WCAG AA
- typefaces: UI/body and monospace (open license, self-hosted), plus a type scale
- ASCII wireframes for desktop and mobile (public page, admin editor, setup wizard)
- one distinctive element that gives the project its own identity; everything else quiet
- a simple project logo idea (SVG, original)

Avoid generic AI-template looks: cream background with terracotta accent, neon-green-on-black hacker clichés, identical soft-shadow cards everywhere, ALL-CAPS eyebrow labels, gradient washes. All tokens are CSS custom properties, because the Appearance screen changes them.

**Quality floor:**
- line length ≤ ~75 characters
- visible keyboard focus
- `prefers-reduced-motion` respected
- semantic HTML/ARIA
- reading works without JavaScript

**Copy:**
- plain, active, sentence case, **no jargon in the admin**: "Your site is live", not "Container healthy"
- buttons say what they do and toasts use the same verb ("Publish" → "Published")
- empty states and errors tell the user what to do next

## 11. Security (all required; secure by default, because strangers will run this)

- **No default passwords** anywhere. All secrets are generated randomly by the installer.
- **Setup wizard:** protected by a one-time token; disabled forever after completion.
- **Passwords:** argon2id, minimum 10 characters, strength meter. **Sessions:** random 32-byte token, `HttpOnly`, `Secure`, `SameSite=Lax`, 14 days, new session on login, server-side logout, "sign out everywhere".
- **CSRF:** per-session token on all state-changing requests + `Origin`/`Referer` check.
- **Rate limiting:** login (per IP + temporary per-account lockout), password reset, invites, general API.
- **Helmet:** strict CSP (nonce'd inline scripts only), `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors 'none'`. Custom CSS must not be able to break out of a `<style>` tag.
- **Uploads:**
  - PNG/JPEG/WebP/GIF only, verified by magic bytes; **no SVG**
  - max size configurable (default 10 MB)
  - random names
  - re-encoded with sharp, max 2400 px
- **Access control:** role checks in services. Restore and user management are owner/admin only.
- **Data handling:** parameterized SQL, escaped output, renderer allow-list.
- **Containers:**
  - run as a non-root user
  - read-only root filesystem where possible
  - only Caddy exposes ports
- **Reset tokens and invite tokens:** single-use, hashed, expiring.
- **Releases:** `npm audit` clean (no high/critical). CodeQL and Dependabot enabled.
- **`SECURITY.md`:** explains how to report vulnerabilities privately.

## 12. Open-source project essentials

- **README.md** (the project's front door):
  - logo, one-line description, screenshots/GIF of light + dark + editor
  - feature list, the one-line install command, requirements
  - "Install in 5 minutes" quick start, link to full docs, license
- **docs/**, written for non-technical users with screenshots:
  - *Getting a VPS and domain* (generic guide; mention common providers neutrally)
  - *Pointing your domain to your server (DNS)*
  - *Installing*, *First steps*, *Writing pages*, *Appearance*, *Users*
  - *Backups & restore*, *Updating*, *Moving to a new server*
  - *Troubleshooting / FAQ* (DNS not ready, ports blocked, certificate errors, forgot password, out of memory, disk full)
  - *Uninstalling*
  - developer docs: architecture, local setup, adding a block, adding a translation, release process
- **Community files:**
  - `LICENSE`, `CONTRIBUTING.md` (setup, coding rules from section 4, commit style, PR checklist)
  - `CODE_OF_CONDUCT.md` (Contributor Covenant), `SECURITY.md`
  - `CHANGELOG.md` (Keep a Changelog format)
  - issue templates (bug report with "output of `docsite status`", feature request), PR template
- **Versioning:** Semantic Versioning. Database migrations are forward-only and tested. Every release notes any breaking changes and upgrade steps.
- **GitHub Actions:**
  - **on every PR:** lint, typecheck, unit + integration tests, Playwright smoke test, ShellCheck on `install.sh` and `cli/`, Docker build
  - **on tag `v*`:** build and push the multi-arch image to GHCR (`ghcr.io/[github-username]/docsite:<version>` and `:latest`), create a GitHub Release with changelog notes
  - **weekly:** installer test on a fresh Ubuntu runner
- **Demo content:** the seed / starter content is realistic and shows off every block type, so screenshots and first impressions look good.

## 13. Testing

**Vitest** must cover at least:
- renderer: every block, XSS attempts, unknown nodes, TOC
- slugs, tree building, nested paths
- publish / unpublish / schedule / revisions / restore
- auth: login, lockout, sessions, CSRF rejection, roles, invites, password reset
- setup wizard: token required, can't re-run
- visibility: drafts, scheduled pages and private spaces hidden everywhere
- uploads: wrong magic bytes, SVG, too large
- backup create + restore round-trip; export → import round-trip
- migrations run on an empty DB and on a DB from the previous version

**Playwright smoke test:**
- complete the setup wizard
- create a space and page
- write with several blocks, publish
- view publicly in light and dark, search for it

## 14. Deployment files

- **`Dockerfile`:**
  - multi-stage, `node:22-slim`, non-root
  - `NODE_OPTIONS=--max-old-space-size=256`
  - `HEALTHCHECK` on `/healthz`
  - multi-arch
- **`deploy/docker-compose.yml`:**
  - `app` + `caddy` services
  - volumes `./data` and `./backups`
  - `restart: unless-stopped`
  - log rotation limits so logs can't fill the disk
- **`deploy/Caddyfile`:** automatic HTTPS, compression, long cache for hashed assets, `www` → apex redirect option.
- **Backups (in-app scheduler):**
  - consistent SQLite backup (online backup API) + media, as a single `.tar.gz`
  - daily by default, keeps 14
  - **automatic backup before every migration/update**
  - clear success/failure shown in admin

## 15. Phases

0. **Plan (stop and wait for approval):** final stack, folder tree, data model, route list, design plan (section 10), installer flow (written out as the exact questions and messages the user will see).
1. **Foundation:** scaffold, tooling, config, DB, migration runner, error handling, i18n setup, `/healthz`, CI workflow for lint/typecheck/test.
2. **Auth, setup wizard and admin shell.**
3. **Spaces and pages:** CRUD, drag-and-drop tree, nested URLs, renderer, public layout, starter content.
4. **Block editor:** all blocks, slash menu, toolbar, autosave, publish flow. (Pause so I can try it.)
5. **Public polish:** search, TOC, themes, code blocks, tags, SEO, sitemap, RSS, mobile.
6. **Media.**
7. **Workflow and management:** revisions, scheduling, preview, Markdown import/export, users + invites, settings, appearance, email.
8. **Self-hosting:** Dockerfile, compose, Caddy, backups/restore, export/import zip, system page + update check, `install.sh`, `docsite` CLI, installer CI test. (Pause so I can test the installer on a real VPS.)
9. **Open-source release:**
   - README, docs, community files, release workflow
   - security review against section 11
   - RAM measurement
   - final test pass
   - tag `v0.1.0`

## 16. Definition of done

- On a fresh Ubuntu VPS with a domain pointed at it: **one command + 4 answers + the browser setup wizard = a working HTTPS site in under 10 minutes**, with no file editing.
- `docsite update` upgrades safely and rolls back automatically on failure. Backups are created automatically and can be restored from the admin or the CLI.
- typecheck, lint, unit, integration, e2e and ShellCheck all pass in CI. The multi-arch image publishes on tag.
- Every item in sections 6–14 is implemented, or listed in the README under "Roadmap" with a reason.
- Idle app memory measured and reported (target < 150 MB). It works on a 1 GB VPS with swap.
- Final summary for me: what was built, how to release, known limitations, suggested roadmap.
