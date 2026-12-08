# Phase 0 plan

Status: **approved 2026-12-05.** Decisions:
- D1: keep `docsite` as the placeholder; rename before v0.1.0.
- D2–D7: as recommended (Node 24 LTS, private spaces readable only when signed in, redirects table, Tiptap 3, MIT).
- D3: install git and Node 24 on this machine (done with fnm instead of nvm-windows, so the system Node 26 is untouched).

Changes made while building (Phase 2):
- Setup ends on `/admin/welcome` (signed in) instead of `/setup/done`, because `/setup*` is switched off the moment setup completes.
- Accent colours and (later) custom CSS are served as a generated stylesheet, `/theme.css?v=<hash>`, instead of an inline `<style>`. The CSP stays free of `unsafe-inline`, and custom CSS cannot escape into the HTML.
- Colour tokens use CSS `light-dark()`, so each colour is declared once for both themes.
- The password strength checker (zxcvbn, about 470 KB gzipped) is downloaded only when someone starts typing a password.

Changes made while building (Phase 3):
- Until the editor arrives (Phase 4), `/admin/pages/:id` is a page details screen: title, address, description, publish/unpublish, delete, and a preview of the rendered draft. The editor will live at `/admin/pages/:id/edit`.
- Only owners and admins can delete a space, because that deletes every page in it. Editors can still create and edit spaces.
- Redirects are recorded by comparing every published page's path before and after a change, so renaming a parent or a space also covers all the pages under it.
- A space's own page (`/<space>`) lists its top-level pages, rather than opening the first page.

Changes made while building (Phase 4):
- `/admin/pages/:id` stays as the page settings screen (address, parent, delete, preview). The editor at `/admin/pages/:id/edit` is where writing happens, and a new page opens straight in it.
- No Tiptap drag-handle extension. It requires the collaboration (Yjs) packages. Blocks move with the ↑/↓ buttons in the block bar or with Alt+Shift+↑/↓, and ProseMirror's own block dragging still works.
- Inserting images waits for the media library (Phase 6). The CSP allows images only from this site, so the image block needs uploads to be useful. Images already in a page stay editable (alt text, caption, width).
- A draft may have an empty title while you write. Publishing requires one.
- Autosave sends the version it started from. If the page was saved from another tab or by another person since then, the save is refused (409). The tab then stops saving and asks you to copy your text and reload, so nobody's work is overwritten. Opening a page never saves anything by itself.
- Tiptap's injected `<style>` is turned off (the CSP blocks it); its few rules live in `editor.css`.
- Code highlighting (planned for Phase 5) arrived early, at your request, in both the editor and the published page. Each code block has its own header with the file name and a language picker. Shiki's colours are turned into `tok-*` classes (its CSS-variables theme), because the CSP forbids the inline `style` attributes Shiki normally writes. The colours are tokens in `tokens.css`, AA for light and dark. The server loads each grammar the first time a page uses it, and the editor downloads each one as a separate file. Loading the C++ grammar takes about 1 s the first time.
- Browser tests (Playwright, Chromium) cover writing, the "/" menu, the block bar, formatting, autosave, publishing and the two-tab conflict. They run in CI as a separate job.

Changes made while building (Phase 5):
- Tags are page details, like the address. They change as soon as the page settings are saved, without publishing again.
- "Hide from search engines" and the "Powered by" line already work: defaults are visible to search engines and line shown. Their switches arrive with the Settings screen in Phase 7. A hidden site answers robots.txt with `Disallow: /`, has no sitemap, and sends `X-Robots-Tag: noindex`.
- "Powered by docsite" is plain text, not a link, until the project has a public home.
- Tag names need at least one Latin letter or digit, because tag addresses use the same slug rules as pages. A tag written only in Sinhala, for example, is dropped. (Search itself works in any script.)
- robots.txt, sitemap.xml and feed.xml always describe the site as an anonymous visitor sees it, so private spaces never appear in them.
- The theme button switches between light and dark on every click (a three-way device / light / dark cycle seemed to skip clicks when the device setting matched). Picking the device's own theme means "follow the device" again. The choice is kept in the browser's localStorage and applied by a tiny script in `<head>`, so the page never flashes the wrong theme. Until a reader picks one, the site default from setup applies.
- Below 900 px the page tree is a slide-in drawer. Without JavaScript it stays above the content.

Changes made while building (Phase 6):
- Uploads keep their format (PNG stays PNG, an animated GIF stays animated) rather than being converted to WebP. Each is still re-encoded by sharp: turned the right way up, all metadata removed (EXIF, GPS, camera details), scaled to at most 2400 px, and refused if it would unpack into more than 60 megapixels.
- A 480 px WebP thumbnail is made for each image, for the library grid and the editor's picker.
- The upload limit (default 10 MB, at most 50 MB) is a setting like "hide from search engines". Its switch arrives with the Settings screen in Phase 7.
- Plain HTML upload forms send the CSRF token inside the multipart body, which is only read after the usual check has run. Such routes must opt in, and the token must be the form's first field. It is checked before any file is read, so an upload with a missing or late token is refused before anything is stored. Scripts send the token in a header as usual.
- Images are only as visible as the pages that show them. Visitors who aren't signed in can open an image only if a page they can see shows it in its published version: published, not scheduled for later, no unpublished parent, not in a private space. Images used only in drafts or not at all, and library thumbnails, are for signed-in users only. Everything else gets the same 404 as a missing file. (Changed at your request after the first Phase 6 commit; the names are also 24 random characters, so they can't be guessed.)
- Because access can change when a page is unpublished, images are not cached for a year. Browsers check back each time, and the unchanged file name serves as the ETag, so a repeat visit costs a 304 with no body. `page_media.published` (migration 0002) records which images each page's published version uses.
- "In use" counts both the draft and the published version of every page. Deleting an image that is still in use is allowed after a warning that lists those pages.
- Alt text in the library is the default when an image is inserted. Each page can then describe the image its own way in the block bar, and that doesn't change the library.
- Wide and full images use more of the article column on the published page. The editor always shows images at the column width.

Changes made while building (Phase 7a: history, scheduling, preview, Markdown):
- Scheduling saves a revision like publishing does. A scheduled page shows its go-live time as its date (sidebar order, feed, sitemap). Edits made after scheduling aren't included; the dialog says to schedule again. Readers see those edits as "Unpublished changes" once the page is live.
- Times are picked and shown in the browser's own time zone, and the zone is named. The server stores exact moments and writes times in UTC, which admin.js rewrites in local time. A site time zone setting isn't needed for this.
- "Cancel schedule" is the existing unpublish: the page goes back to being a draft. "Publish now" on a scheduled page publishes it right away.
- History and restore are server-rendered screens (`/admin/pages/:id/history`, `/history/:revId`, and a restore form). The planned JSON routes for revisions aren't needed and weren't added.
- Preview opens in a new tab. It saves the draft first, then shows the page in the public layout with a banner. It is never cached or indexed.
- Markdown export is at `/admin/pages/:id/export.md` and exports the saved draft. Callouts become GitHub alerts (`> [!TIP]`), expandable sections become `<details>`, and a code block's file name is written as `title="…"`. Importing an exported file gives back the same blocks. An image's width (wide, full) has no Markdown form, so it isn't kept.
- Markdown import lives on the space's page list. It takes up to 20 files of up to 2 MB each. Each file becomes a draft page, and either every file is imported or none is. The title comes from the front matter, then from a leading `# Heading`, then from the file name. Raw HTML in a file shows as text.

Changes made while building (Phase 7b: users, email, settings, appearance):
- Users is a server-rendered screen (`/admin/users`) with plain forms; the planned JSON routes for users and invites aren't needed. A new invite or reset link is shown once, on the page the form returns, because only its hash is stored. With email set up it is also sent; if sending fails, the page says why and the link is still there to copy.
- An invite with an address can only create an account for that address. An invite without one is a link that anyone holding it can use. Invites last 7 days. Reset links an admin makes last 24 hours (they are passed on by hand); "Forgot password" links still last 2 hours.
- Nobody changes their own role or removes themselves on the Users screen, so a site always keeps an owner. Only owners can make owners or change another owner. Admins can't cancel an invite that would make an owner.
- "Forgot password" sends the email only when email is set up, and answers the same whether or not the address has an account. The email is sent after the page is returned, so timing doesn't tell either.
- Email is plain text only (no HTML, no tracking). The SMTP password is encrypted with AES-256-GCM using a key derived from `APP_SECRET`. If `APP_SECRET` changes, the Settings screen asks for the password again instead of failing.
- The site time zone (Settings → General) decides which day public dates fall on. Admin screens still show times in the browser's own zone.
- Fonts come from the fontsource packages and are copied into the client build. Only the latin and latin-ext subsets are included, and the server only loads the chosen pairing's stylesheet. "Classic" uses Source Serif 4 for reading and the device's own sans-serif for menus. "System" downloads no fonts.
- Custom CSS is served at `/custom.css` and loaded on the public site only, never on admin screens. That way a mistake in it can't lock anyone out of the screen that fixes it.
- The live preview is an iframe of the public site as a signed-out reader sees it. Each preview is drawn from that admin's unsaved draft, which is kept in memory for their session only. Nothing is saved until "Save appearance".
- The logo and favicon are resized to PNG and stored in `data/brand`, then served from `/media/brand/...`. `/favicon.ico` redirects to the small favicon.
- The home page has three layouts: sections then latest pages, sections only, or latest pages first. The site description is no longer shown on the home page; it is used only for search engines and the RSS feed.

Added after Phase 7b (asked for by the owner, not in the original spec):
- Video block for YouTube and Vimeo ("/video" in the editor, or paste a link on an empty line). Only those two sites are accepted; links are reduced to the video id, an unlisted-video hash and a start time, and every address is rebuilt from those.
- To keep "no tracking", readers see a thumbnail stored in our own media library and a play link. Nothing loads from the video site until they press play; then the player comes from youtube-nocookie.com, or from Vimeo with dnt=1. Without JavaScript the link opens the video's own page. The CSP's frame-src allows only those two player hosts.
- When a video is added, the server asks the site's oEmbed endpoint for the title and fetches the thumbnail once (fixed hosts only, no redirects, 8-second timeout, size cap). The thumbnail is re-encoded like any upload and named `youtube-<id>` / `vimeo-<id>` in the library, so the same video reuses it. If the site can't be reached, the video is still added, with a plain play button.
- Markdown: a video exports as a link on its own line, and a YouTube or Vimeo link alone on a line imports as a video (thumbnails aren't fetched on import; the editor offers "Get thumbnail").

Changes made while building (Phase 8a: backups, restore, System screen):
- Backups use a small tar reader and writer of our own (`src/shared/tar.ts`, gzip from Node's zlib) instead of node-tar. Archives open with any normal `tar -xzf`. On restore, each entry name is checked against an allow-list (`backup.json`, `database.sqlite`, `media/<name>`, `media/thumbs/<name>`, `brand/<name>`), so a crafted archive can't write anywhere else.
- A backup is a `.tar.gz` named `docsite-YYYYMMDD-HHMMSS-<kind>.tar.gz`. The kinds are auto, manual, pre-update, pre-restore and pre-migration. It holds a `backup.json` description (app version, database schema, kind, time), a consistent copy of the database taken while the site runs, and the images and brand files. The backups folder is the list. The database only logs each attempt, so a failure can be shown.
- Before a database upgrade on start, a full backup is now made (it was a copy of the database only). The old `pre-migration-*.sqlite` files are no longer made.
- Restoring happens on the next start, not while the site is running. After the owner's password is checked and a pre-restore backup is made, a marker file is left in the data folder. On start, before the database opens, the backup is unpacked into a staging folder, the database is checked, and then the database, images and brand files are swapped in. If anything fails, the site starts as it was, and the Backups screen says why. A backup from a newer version is refused.
- In Docker (`DOCSITE_SUPERVISED=true`), the app restarts itself after a restore is confirmed, and the page waits for it to come back. Without a supervisor, the page says to restart.
- Daily backups run inside the app (checked every minute). After a failure, it tries again an hour later. "How many to keep" applies to daily backups only. `AUTO_BACKUPS` is the installer's answer and is the default until the schedule is changed on the screen. The dashboard warns when the last backup failed or none has worked for two days.
- Owners and admins can make and download backups. Only owners can restore. The System screen (owner only) shows version, health, memory, database, image, backup and disk sizes, and the update check. The dashboard warns about low disk space (under 1 GB or 5 %) and new releases.
- The update check asks GitHub's releases API for the newest release of this project, once a day when switched on (the default), and never sends anything about the site. Release notes are shown as plain text.
- `node dist/bin/backups.js create|restore` does the same from the command line, for the `docsite` command in Phase 8d.

Changes made while building (Phase 8b: export and import):
- Import and export is its own screen (`/admin/import-export`, owners and admins), linked from the Backups screen rather than the top menu, to keep the menu short.
- The .zip holds `site.json` and a `README.txt` first, then `pages/<space>/<page>.md` (child pages in a folder named after their parent), `media/` and `brand/`. `site.json` holds the settings that move with a site, the spaces, the page tree with status, dates and tags, image descriptions and redirects. Not included: accounts, email settings, page history.
- A live page is exported as readers see it. Unpublished changes go in a `.draft.md` beside it, and on import they become the draft again. Scheduled pages stay scheduled.
- Import works only on an empty site (no spaces, no images), so nothing gets mixed up. Setup's "Start empty" gives one. Everything in the file is checked before anything is written. Pages are created through the same services as the editor, and images are re-encoded like uploads but keep their names, so `/media/...` links in pages still work. Spaces, pages, tags, redirects and settings are written in one transaction. If it fails, the images stored so far are removed again.
- Imported pages keep their creation and publishing dates. Video thumbnails, which Markdown doesn't carry, are found again among the imported images. An image's width (wide, full) is lost, as with single-page Markdown export; a backup keeps everything.
- The upload is streamed to a temporary file (up to 2 GB), not held in memory.

Changes made while building (Phase 8c/8d: image, compose, installer, `docsite`):
- The image uses Node 24 (as agreed in Phase 0) rather than the spec's `node:22-slim`. The app runs as the `node` user, with only `/data` and `/backups` writable.
- The image also carries `deploy/docker-compose.yml` and `cli/docsite`. The installer and `docsite update` copy them out of the image, so the compose file and the command always match the running version, and the installer needs no other downloads. The Caddyfile is written by the installer and `docsite domain`, not copied: it depends on whether there's a domain and an email.
- The app's port is always published on `127.0.0.1` only (`APP_PORT`, default 3000). `docsite` uses it for health checks, and it is what your own reverse proxy points at. "Running behind an existing proxy" is `COMPOSE_PROFILES=` (empty) in `.env`, not a separate `BUNDLED_PROXY` variable. See docs/reverse-proxy.md.
- `--yes` without `--domain` installs on the server's IP over HTTP, with the warning. In the installer, `--yes` accepts every default. In `docsite`, `--yes` answers yes, so `sudo docsite restore <file> --yes` doesn't stop to ask.
- Supported systems: Ubuntu 22.04, 24.04 and 26.04, and Debian 12 and 13 (amd64 and arm64). Below 1 GB of memory the installer stops.
- The firewall allows every port `sshd` listens on, not only 22, so a server with SSH on another port isn't locked out.
- The setup token is 128 bits (32 hex characters), so the link fits an 80-column terminal. `APP_SECRET` is 256 bits.
- `docsite update`: download the new image first (nothing changes if that fails), make a pre-update backup, switch, then wait for `/healthz` to report the new version. If it doesn't within 2 minutes, it puts back the old compose file, command and version, and leaves a restore marker for the pre-update backup. The old version restores it as it starts, so a database the new version had already migrated is replaced too.
- **"Update now" in the admin** (added after Phase 8, at the owner's request): the System page has an "Update to X now" button for the owner, behind their password. The app can't update itself, because that needs Docker, and control of Docker is control of the server. So the app only creates an empty file, `data/update-request`. A systemd path unit that the installer sets up (`docsite install-updater`) sees it and runs `docsite apply-update-request` as root. That command deletes the file and runs the same `docsite update` as the command line, always to the newest release; the file's contents are never read. Progress goes to `data/update-status.json`, written root-side through a temp file in `/opt/docsite` and a rename, so a link planted in `data/` can't redirect it. The page follows it until the new version is up. From 0.1.0-rc.3 on, `docsite update` sets the helper up again after each update. Sites on rc.2 or older run `sudo docsite install-updater` once after updating, since their update runs the old command, which has no helper. Without systemd, the page keeps showing the command.
- `docsite restore` also takes a path to a backup copied from another server. That is how a site moves exactly, history and accounts included.
- `docsite logs` shows readable lines (`--raw` for the JSON). `docsite uninstall` keeps `/opt/docsite` unless `--delete-data` is given and confirmed by typing "delete".
- CI runs ShellCheck, builds the image, and runs the real installer on a fresh Ubuntu 24.04 runner, on every push and weekly. The run covers install, the setup token, `status`, `backup`, `logs`, running the installer again (repair keeps the secrets), an update, a broken update that must roll back, `restore` and `uninstall`. The domain and HTTPS path can only be tested on a real server.
- The install command is "download, then `sudo bash install.sh`", not the spec's `curl … | sudo bash`. On current Ubuntu, sudo runs a piped script in the background of its terminal. The first question then stops the script for good, and Ctrl+C can't end it. The piped form still works with `--yes` and every answer given as an option. Without `--yes`, the installer detects it and stops with the right command instead of hanging.
- Behind NAT (a VM, or a home server), the installer asks which address the site will be opened at (`--ip` to give it). `PUBLIC_URL` must match the browser's address, or every form is refused by the origin check.
- The release workflow (on a `v*` tag) builds amd64 and arm64 images for GHCR and creates the GitHub Release. Pre-release tags such as `v0.1.0-rc.1` don't move `:latest`.

Added after Phase 8 (asked for by the owner, not in the original spec): visitor statistics.
The spec said "no tracking or analytics". The owner asked for statistics that comply with GDPR and the cookie rules and collect only what is needed. So they are counted on the server, store nothing on the reader's device, and need no cookie banner:
- **What is counted:** page views of public pages (home, spaces, pages, tags, the search page), and addresses that answered "not found". Not counted: signed-in team members, bots (by user agent, or a request without `Accept-Language`), browser prefetches, and readers whose browser sends Do Not Track or Global Privacy Control.
- **Unique visitors without cookies:** a hash of a daily random key + IP address + user agent. The key and the day's hashes are deleted the next day, so visits can't be linked across days or back to a person. IP addresses and user agents are never stored. A visitor is counted once per day; "visitors" over a week is the sum of the days.
- **What is stored:** only counts per day (`stats_daily`: day, kind, key, count). There is nothing per visitor besides that day's hashes. Kept for 25 months.
  - Per page view: the page's path (query strings dropped).
  - Per visitor and day: their entry page, the source (the referring site's name, or `utm_source`/`ref`), country, device type (desktop, mobile, tablet), browser and operating system.
  - Per search: the words searched (lowercased), and separately the searches that found nothing. Instant search counts only the query people stop at, not every keystroke.
  - Per "not found": the path, and the page that linked to it.
  - New keys per day and kind are capped (500), so junk requests can't fill the database.
- **Country:** looked up in DB-IP's free "IP to Country Lite" database (CC BY 4.0, credited on the screen). It is bundled in the image, about 8 MB, refreshed with each release, and no outside service is asked.
- **Screens:**
  - **Statistics** (`/admin/stats`), for owners, admins and editors. Range: today, 7 days, 30 days, 12 months. Shows:
    - visitors and page views, with the change from the previous period
    - visitors over time
    - a world map shaded by country, plus a table
    - top pages, entry pages, sources, devices, browsers and systems
    - site search terms, and searches with no results
    - broken links
  - **Live:** "visitors in the last 5 minutes" and the pages they are on, updated every 15 seconds.
  - **Dashboard:** a summary card with live and today's numbers.
- **Settings → Visitor statistics:** on by default. Turning it off stops counting and deletes all statistics. The Privacy text on the Settings screen follows the switch. docs/privacy.md gets a notice site owners can adapt.
- Charts are server-rendered SVG (CSP-safe, no chart library). Colours are a single-hue ramp of the site's accent, and every chart has a table.

`docsite` is still a placeholder for the project name, CLI command and image name.

---

## 0. Decisions needed before Phase 1

| # | Question | My recommendation |
|---|---|---|
| D1 | **Project name and GitHub repo.** Needed for the CLI name, image name, `/opt/<name>`, logo and copy. | Choose one before Phase 1, so we never have to rename. |
| D2 | **Node version.** The spec says Node 22. Node 22 stops getting maintenance in **April 2027**, about 4 months from now. Node 24 is the current LTS (until April 2028). | **Node 24 LTS.** Everything in the stack supports it. |
| D3 | **Local tooling.** This machine has **no git** and **no Docker**. Node here is 26, and native modules (`better-sqlite3`, `sharp`) may not have prebuilt binaries for it yet. | Install git (needed to commit after each phase) and `nvm-windows` with Node 24. Docker Desktop is optional: CI builds the image. If you want, I can work in WSL2 instead. |
| D4 | **What "private space" means.** | Only signed-in team members can read it: in the admin, or on the public URLs while signed in (shown with a "Private" banner). It never appears to anonymous visitors anywhere. |
| D5 | **Slug changes on published pages** break old links. | Add a small `redirects` table so old URLs return a 301 redirect automatically. This is an **addition to the spec** (about 1 table and 1 service), so I need your OK. |
| D6 | **Tiptap version and drag handle.** Tiptap 3 moved most former Pro extensions, including the drag handle, to MIT. | Use Tiptap 3. Check each extension's license in Phase 4. Use up/down controls for any extension that isn't MIT. |
| D7 | **License.** | MIT, as written. |

---

## 1. Final stack

The stack is the same as spec section 3, with these specifics:

| Area | Choice and notes |
|---|---|
| Runtime | Node **24** LTS (see D2), ESM only, TypeScript 5.x `strict`, plus `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes` |
| Web | Fastify 5 and the plugins listed in the spec. Eta templates are precompiled in production. |
| DB | `better-sqlite3`, WAL, `foreign_keys=ON`, `busy_timeout=5000`, `synchronous=NORMAL`. FTS5 with the `unicode61 remove_diacritics 2` tokenizer. |
| Migrations | `src/db/migrations/NNNN_name.sql`, recorded in a `schema_migrations` table. Each migration runs in its own transaction. Before any pending migration runs, the app takes a `pre-migration` backup. |
| Background jobs | A small in-process scheduler (`src/jobs/`) with a 60 s tick. It runs daily backups, the update check, and expired-session/token cleanup. There is no cron to configure on the host. **Scheduled publishing needs no job**, because visibility is a query condition (section 3). |
| Editor | Tiptap 3 and ProseMirror, bundled with esbuild into `/assets/admin.[hash].js` |
| Highlighting | Shiki with the **JavaScript regex engine** (no WASM, less memory). Languages load lazily. Output uses dual themes (CSS variables), so code switches between light and dark with no re-render. |
| Images | `sharp`, `concurrency(1)`, cache disabled to save RAM. Images are re-encoded to WebP (GIFs stay GIF so animation is kept), max 2400 px, EXIF stripped. |
| Markdown import/export | `markdown-it` for import (Markdown → Tiptap JSON through the same allow-list). Export uses our own serializer per block. |
| Zip | `yazl` / `yauzl`, which are small, streaming, and have no native code. |
| Tar backups | `tar` (node-tar) with gzip |
| Tests | Vitest, `fastify.inject`, Playwright (Chromium only in CI to keep it fast) |
| Public JS | Plain TS. Budget: < 20 KB gzipped, **enforced by a CI size check** |

**Memory plan for < 150 MB:** a single process, `--max-old-space-size=256` as a ceiling, `sharp` cache off, Shiki grammars loaded on demand, prepared statements cached, and no in-memory page cache (SQLite is the cache). Measured in Phase 9.

---

## 2. Folder tree

The tree follows the spec, with three changes, each explained below the tree.

```
src/
  server.ts               # process entry: config → db → migrate → app.listen → jobs
  app.ts                  # buildApp(deps): registers plugins, modules, error handler (used by tests)
  config.ts               # Zod-validated env
  db/
    connection.ts  migrate.ts  migrations/0001_init.sql …
  jobs/                   # (new) scheduler.ts, backup.job.ts, update-check.job.ts, cleanup.job.ts
  modules/
    auth/       auth.routes.ts auth.service.ts auth.repository.ts auth.schemas.ts session.plugin.ts
    setup/      wizard steps, token check, starter content loader
    spaces/ pages/ revisions/ tags/ media/ search/ redirects/(D5)
    users/ settings/ appearance/ backups/ portability/(new: zip export/import) system/ mail/
  content/
    blocks/               # (changed) one file per block: schema + render + plaintext + markdown
      paragraph.ts heading.ts code-block.ts callout.ts details.ts image.ts table.ts … index.ts
    schema.ts             # builds the allow-list from blocks/index.ts
    render.ts  toc.ts  plaintext.ts  markdown.ts  highlight.ts  urls.ts (URL allow-list)
  i18n/        locales/en.json  index.ts
  web/         public routes (thin)
  admin/       admin routes (thin)
  views/       layouts/ partials/ public/ admin/ setup/ errors/
  shared/      errors.ts slug.ts csrf.ts time.ts types.ts tree.ts crypto.ts
  bin/         reset-password.ts  (run by `docsite reset-password` inside the container)
client/
  public/      theme.ts search.ts toc.ts code.ts drawer.ts main.ts
  admin/       editor/ (extensions/, slash-menu, toolbar, blocks/), tree.ts, media.ts, appearance.ts …
  styles/      tokens.css base.css content.css public.css admin.css print.css
  fonts/       self-hosted woff2 (latin + latin-ext subsets)
starter/       example-docs.json  example-tutorials-ctf.json   (starter content as Tiptap JSON)
cli/           docsite (bash)  lib/*.sh
install.sh
deploy/        docker-compose.yml  Caddyfile  .env.example
scripts/       seed.ts  build-client.ts  check-bundle-size.ts  dev.ts
tests/         unit/  integration/  e2e/  fixtures/ (incl. a DB from each released version)
docs/          user + developer docs
.github/       workflows/ ISSUE_TEMPLATE/ PULL_REQUEST_TEMPLATE.md dependabot.yml
Dockerfile  .dockerignore  eslint.config.js  .prettierrc  tsconfig.json  vitest.config.ts  playwright.config.ts
```

**Why the changes:**

- **`content/blocks/` (one file per block).** The spec wants "add a block type" to touch only a few files. With this layout, adding a block means:
  1. a server block file
  2. one line in `blocks/index.ts`
  3. a client editor extension
  4. CSS in `content.css`
  5. i18n strings

  The renderer, plain-text extractor, TOC and Markdown code loop over the registry instead of a big `switch`.
- **`jobs/`.** Scheduled work needs one obvious home rather than being hidden inside services.
- **`modules/portability/`.** Zip export/import draws on pages, media and settings, so it belongs to none of those modules.

---

## 3. Data model

These are all the tables. Changes from the spec are marked **[+]** with the reason.

```sql
users            id, email UNIQUE COLLATE NOCASE, name, password_hash, role CHECK(owner|admin|editor),
                 created_at, updated_at, last_login_at
sessions         id, token_hash UNIQUE, user_id→users ON DELETE CASCADE, csrf_token, expires_at,
                 created_at, last_seen_at [+], ip, user_agent
login_attempts   [+] key (normalized email), failures, window_started_at, locked_until
invites          id, email NULL [+], role, token_hash UNIQUE, expires_at, created_by, used_at
password_resets  id, user_id, token_hash UNIQUE, expires_at, used_at
spaces           id, title, slug UNIQUE, description, icon, position, visibility, created_at, updated_at
pages            id, space_id→spaces ON DELETE CASCADE, parent_id→pages NULL ON DELETE CASCADE,
                 slug, position,
                 title, description, draft_json, draft_updated_at [+],            -- editor side
                 status CHECK(draft|published), publish_at NULL,
                 published_title [+], published_description [+],                 -- reader side
                 published_json, published_html, toc_json, plain_text, reading_minutes,
                 created_by, updated_by, created_at, updated_at, published_at
                 UNIQUE INDEX (space_id, IFNULL(parent_id, 0), slug) [+]
page_revisions   id, page_id, title, description [+], content_json, created_by, created_at
tags             id, name, slug UNIQUE
page_tags        page_id, tag_id  PK(page_id, tag_id)
media            id, filename UNIQUE, original_name, mime, size, width, height, alt,
                 uploaded_by, created_at
page_media       [+] page_id, media_id   (which pages use which images)
settings         key PRIMARY KEY, value (JSON text), updated_at
backups          id, filename, size, kind CHECK(auto|manual|pre-migration|pre-update|pre-restore),
                 status CHECK(ok|failed) [+], error NULL [+], created_at
redirects        [+ D5] from_path UNIQUE, page_id, created_at
schema_migrations version, applied_at
pages_fts        FTS5(published_title, published_description, plain_text,
                 content='pages', content_rowid='id'), kept in sync by triggers
```

**Why the changes:**

- **`published_title` / `published_description`.** The spec says readers only ever see published content. Without these columns, renaming a published page in the editor would change the live title before you click Publish.
- **`draft_updated_at`.** This powers the "unpublished changes" badge (`draft_updated_at > published_at`), so we don't have to diff JSON.
- **The unique slug index uses `IFNULL(parent_id, 0)`.** In SQLite, `UNIQUE(space_id, parent_id, slug)` does **not** stop duplicate top-level slugs, because NULLs count as distinct.
- **`login_attempts` (keyed by email, not by user id).** Per-account lockout then behaves the same for emails that don't exist, so attackers can't use it to find out which accounts exist.
- **`sessions.last_seen_at`.** The "active sessions" list needs it. It is updated at most once per 5 minutes to avoid write churn.
- **`invites.email` can be NULL.** This allows a copyable invite link with no email address (works without SMTP).
- **`page_media`.** This is how we "warn if in use" before deleting media. It is rebuilt from the page JSON on each save, so we never scan every page.
- **`backups.status` / `error` and the extra kinds.** The admin must clearly show failures, and the update/restore flows each take their own safety backup.
- **Publishing a revision also snapshots title and description**, so a restore brings back the whole page, not only the body.
- **Retention:** keep the last 50 revisions per page, pruned in the same transaction as each publish.

**Visibility rule.** One SQL fragment in `pages.repository.ts` is used everywhere public: pages, sidebar, search, sitemap, RSS, prev/next, tags.

```sql
p.status = 'published' AND (p.publish_at IS NULL OR p.publish_at <= :now)
AND s.visibility = 'public'
```

A dedicated test suite checks each public surface against drafts, scheduled pages and private spaces.

**Ancestors:** a child page of a draft parent is also hidden, so a URL path never exposes an unpublished parent. This is done with a recursive CTE when building the tree.

**Scheduling:** "Schedule" renders the page now and stores it with `status='published'` and a future `publish_at`. It goes live by itself when the time passes, with no job and no restart. A page that is already live can't be scheduled. Instead it offers "Publish changes now". This avoids hiding a live page by mistake.

**Settings keys** are typed by a Zod schema in `settings.service.ts`, grouped as `site.*`, `appearance.*`, `seo.*`, `smtp.*` (password encrypted with `APP_SECRET`), `backups.*`, `updates.*` and `setup.*`.

---

## 4. Route list

### Public (`src/web/`)

| Method | Path | Notes |
|---|---|---|
| GET | `/` | home: spaces and latest pages (the layout option comes from Appearance) |
| GET | `/:space` | space landing page (the first page, or an overview of its pages) |
| GET | `/:space/*` | nested page `/<space>/<parent>/<page>`. Checks `redirects` before returning 404. |
| GET | `/tags`, `/tags/:tag` | tag index and the pages for one tag |
| GET | `/search?q=` | full results page (works without JS) |
| GET | `/api/search?q=&limit=` | JSON for the Ctrl/Cmd+K modal (rate-limited) |
| GET | `/sitemap.xml`, `/robots.txt`, `/feed.xml` | `robots.txt` disallows everything when "hide from search engines" is on |
| GET | `/media/:filename` | uploaded images, long cache |
| GET | `/assets/*` | hashed JS/CSS/fonts, `immutable` |
| GET | `/healthz` | `{ok, version, db}`; no auth; doesn't reveal anything sensitive |

**Reserved slugs** (spaces can't use them): `admin setup api assets media tags search healthz feed.xml sitemap.xml robots.txt favicon.ico`.

### Setup (`src/modules/setup/`)

| Method | Path | Notes |
|---|---|---|
| GET | `/setup?token=` | checks the token (constant-time), then stores a short-lived signed `setup` cookie so the token drops out of the URL |
| GET/POST | `/setup/welcome`, `/setup/account`, `/setup/content`, `/setup/look` | each step validates and saves its answers to a temporary `setup.draft` setting |
| POST | `/setup/finish` | **one transaction:** create the owner, settings and starter content, then mark `setup.completed_at`, sign the owner in, and go to `/setup/done` |
| GET | `/setup/done` | next steps |

Until setup is complete, every other route redirects to `/setup`, except `/healthz` and `/assets/*`. After it is complete, every `/setup*` route returns 404.

### Admin pages (server-rendered, `src/admin/`)

```
GET  /admin/login  POST /admin/login  POST /admin/logout
GET  /admin/forgot  POST /admin/forgot  GET/POST /admin/reset?token=
GET  /admin/invite?token=  POST /admin/invite            (accept an invite: name + password)
GET  /admin                              dashboard
GET  /admin/spaces  /admin/spaces/new  /admin/spaces/:id
GET  /admin/spaces/:id/pages             page tree
GET  /admin/pages/:id/edit               editor
GET  /admin/pages/:id/preview            renders the draft with the public layout
GET  /admin/pages/:id/history  /admin/pages/:id/history/:revId
GET  /admin/media
GET  /admin/users                        owner/admin
GET  /admin/appearance                   owner/admin
GET  /admin/settings                     owner/admin
GET  /admin/backups                      owner/admin (restore: owner only)
GET  /admin/import-export                owner/admin
GET  /admin/system                       owner
GET  /admin/account
```

### Admin JSON API (`/admin/api/*`)

Every state-changing request needs the CSRF header and passes the Origin check.

```
spaces     POST /spaces  PATCH /spaces/:id  DELETE /spaces/:id  POST /spaces/reorder
pages      POST /pages  PATCH /pages/:id (meta)  PUT /pages/:id/draft (autosave)
           POST /pages/:id/publish | /unpublish | /schedule  DELETE /pages/:id
           POST /pages/move  {id, parentId, position}         (drag-drop + keyboard fallback)
           GET  /pages/:id/export.md   POST /pages/import-md
           GET  /pages/lookup?q=                               (internal link picker)
revisions  GET /pages/:id/revisions  POST /revisions/:id/restore   (restore → into draft)
tags       GET /tags?q=  PUT /pages/:id/tags
media      POST /media (multipart)  PATCH /media/:id (alt)  DELETE /media/:id  GET /media?q=&page=
users      POST /invites  DELETE /invites/:id  PATCH /users/:id (role)  DELETE /users/:id
           POST /users/:id/reset-link
appearance PUT /appearance  POST /appearance/preview  POST /appearance/logo|favicon
settings   PUT /settings/:group  POST /settings/smtp/test
backups    POST /backups  GET /backups/:id/download  POST /backups/:id/restore  PUT /backups/schedule
portability GET /export.zip  POST /import (multipart zip, into an empty site only)
system     GET /system/status  POST /system/check-updates  PUT /system/update-check (on/off)
account    PATCH /account  PUT /account/password  GET /account/sessions
           DELETE /account/sessions/:id  POST /account/sessions/revoke-all
```

**Roles:**
- **editor:** content and media
- **admin:** also users (except owners), appearance, settings, backups (create/download), import/export
- **owner:** everything, including restore and System

The checks happen in services, not only in routes, so tests can cover them directly.

**Restoring from the admin:** the backup is staged in `data/restore-pending/`, then the process exits cleanly. Docker restarts it, and on startup the app swaps the files in before it opens the DB. This avoids replacing a live SQLite file. The page shows "Restoring… this takes about 20 seconds" and polls `/healthz`.

---

## 5. Design plan

### 5.1 Identity: one distinctive element, "the margin thread"

Everything is quiet except a single **2 px accent thread** that runs down the **right TOC rail**:
- It fills from the top as you read, so it doubles as reading progress.
- At the current section it ends in a small notch beside the heading name.
- The same notch marks the current page in the left sidebar and the active step in the setup wizard.
- In the logo it appears as the bookmark ribbon.

It's useful (where am I, how far along), it's one element, it works in both themes, and it adapts to any accent color. With `prefers-reduced-motion` it updates without animation. Without JS it doesn't appear, and the TOC is still a plain list of links.

Things we deliberately avoid:
- card grids with soft shadows (lists and hairline borders instead)
- gradients
- all-caps eyebrow labels
- cream/terracotta and neon-on-black colour schemes

### 5.2 Color tokens (CSS custom properties, all checked for WCAG AA)

The accent is a **deep ink teal**. It is calm for night reading, and it doesn't read as "hacker green" or "corporate blue".

| Token | Light | Dark | Use / contrast |
|---|---|---|---|
| `--c-bg` | `#FFFFFF` | `#121519` | page |
| `--c-surface` | `#F4F6F8` | `#1A1E24` | sidebar, code, inputs |
| `--c-border` | `#DCE1E6` | `#2C323A` | hairlines |
| `--c-text` | `#1B1F24` | `#E4E7EB` | body, ≈16:1 / ≈14:1 |
| `--c-muted` | `#5A6370` | `#9AA3AE` | meta text, ≈6.1:1 / ≈7.2:1 |
| `--c-accent` | `#0F6E74` | `#5CC8CF` | links, thread, buttons, ≈6.0:1 / ≈9.1:1 |
| `--c-accent-contrast` | `#FFFFFF` | `#0B1F21` | text on an accent button |

**Callouts.** The callout body uses `--c-text`, so text contrast always passes. The border and icon colours below meet ≥ 3:1 (non-text) and ≥ 4.5:1 where they are used as text in the label.

| Callout | Light border / bg | Dark border / bg |
|---|---|---|
| info | `#1D5FBF` / `#EEF4FD` | `#6EA8F5` / `#16233A` |
| tip | `#1F7A3A` / `#EDF7EF` | `#6FCF8A` / `#15281C` |
| warning | `#8A5A00` / `#FDF6E3` | `#E8B54A` / `#2E2410` |
| danger | `#B42318` / `#FDEEEC` | `#F47F73` / `#341A18` |

**Contrast checks.** A unit test (`tests/unit/contrast.test.ts`) computes every pair above. The same contrast code runs in the **accent colour picker**: it derives the dark variant by raising lightness in OKLCH until it reaches ≥ 4.5:1 on `--c-bg`, and it warns (and offers a fix) when the light accent fails.

### 5.3 Typefaces (all OFL, self-hosted, woff2, latin + latin-ext subsets)

- **UI/body: Atkinson Hyperlegible Next.** It was designed for legibility, with clearly different `Il1` and `0O` shapes, which matters for flags, hashes and commands in writeups. It is also not the default "every docs site uses Inter" look.
- **Mono: JetBrains Mono.** Excellent for code, with clear `0/O` and `l/1` and readable at small sizes. Ligatures are **off** by default.
- **Bundled pairings for Appearance:**
  1. Hyperlegible (default): Atkinson Hyperlegible Next + JetBrains Mono
  2. Plex: IBM Plex Sans + IBM Plex Mono
  3. Classic: Source Serif 4 (headings + body) + Source Code Pro
  4. System: system UI stack + system mono stack (zero downloads)

  Only the selected pairing's files are linked, preloaded and cached.

**Type scale** (ratio ≈ 1.2 from a 17 px reading size; UI text 15 px):

| Token | Size / line-height | Use |
|---|---|---|
| `--fs-xs` | 13 / 1.4 | badges, captions |
| `--fs-sm` | 15 / 1.5 | UI, sidebar, TOC |
| `--fs-body` | 17 / 1.65 | reading text |
| `--fs-code` | 14.5 / 1.55 | code blocks |
| `--fs-h4` | 20 / 1.35 | |
| `--fs-h3` | 24 / 1.3 | |
| `--fs-h2` | 29 / 1.25 | |
| `--fs-h1` | 35 / 1.2 | page title |

The measure is `max-inline-size: 68ch` (≤ 75 characters). Spacing uses a 4 px grid (`--sp-1`…`--sp-8`). Radius: `--radius: 6px`, applied to everything; no pill shapes. Layout uses logical properties throughout.

### 5.4 Logo idea (original SVG)

The logo is an open page whose right edge carries the accent bookmark ribbon (the "thread"), with a notch cut into the ribbon's foot. It has two shapes and one accent. It works as a 16 px favicon, and its colours follow `currentColor` and `--c-accent`.

```svg
<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
  <rect x="5" y="4" width="20" height="24" rx="3" fill="none" stroke="currentColor" stroke-width="2.5"/>
  <path d="M10 11h8M10 16h10M10 21h6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>
  <path d="M22 2h6v15l-3-2.5L22 17z" fill="var(--c-accent, #0F6E74)"/>
</svg>
```

### 5.5 Wireframes

**Public page, desktop (≥ 1200 px)**

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│ [◧ Site name]   Guides  Tutorials  CTF      [ 🔍 Search…        Ctrl K ]   [◐]        │
├───────────────────┬──────────────────────────────────────────────┬───────────────────┤
│ ▾ Getting started │ Tutorials › Linux › Permissions               │ On this page      │
│   Install         │                                               │ ┃ Overview        │
│ ▾ Linux           │ File permissions explained                    │ ┃ Reading ls -l   │
│ ▌  Permissions    │ How rwx, chmod and umask actually work.       │ ┣━ chmod numbers  │
│    Processes      │ #linux #basics · Updated 3 Dec · 6 min read   │ │  umask          │
│ ▸ Networking      │                                               │ │  Summary        │
│ ▸ Web exploitation│ ## Overview  #                                │ │                 │
│                   │ Body text at a 68ch measure ……………………………… │ │                 │
│                   │ ┌ bash ─────────── setup.sh ──────── [Copy]┐  │ (thread = accent, │
│                   │ │ chmod 755 script.sh                      │  │  fills as you     │
│                   │ └──────────────────────────────────────────┘  │  read; notch at   │
│                   │ ┃ ⓘ Tip  Use symbolic mode when…             │  │  current section) │
│                   │ ▸ Hint (click to reveal)                      │                   │
│                   │ ─────────────────────────────────────────     │                   │
│                   │ ← Previous: Install      Next: Processes →    │                   │
├───────────────────┴──────────────────────────────────────────────┴───────────────────┤
│ Footer text · links                                          Powered by docsite        │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

**Public page, mobile (360 px)**

```
┌──────────────────────────────┐      Drawer (☰)                 Search (🔍)
│ ☰  ◧ Site name        🔍  ◐  │      ┌────────────────────────┐   ┌────────────────────────┐
├──────────────────────────────┤      │ Space: [Tutorials ▾]   │   │ [ chmod_            ] ✕ │
│ Tutorials › Linux            │      │ ▾ Getting started      │   │ ▌File permissions…     │
│ File permissions explained   │      │ ▾ Linux                │   │   …use **chmod** 755…  │
│ 6 min read · Updated 3 Dec   │      │ ▌  Permissions         │   │  Processes             │
│ ┌ On this page          ▾ ┐  │      │    Processes           │   │   …                    │
│ └──────────────────────────┘ │      │ ▸ Networking           │   │ ↑↓ to move · ↵ to open │
│ Body text, 17px …            │      └────────────────────────┘   └────────────────────────┘
│ ┌ bash ──────────── [Copy] ┐ │
│ │ chmod 755 script.sh      │→│  (code scrolls sideways, page never does)
│ └──────────────────────────┘ │
│ ← Install       Processes →  │
└──────────────────────────────┘
```

**Admin editor (desktop)**

```
┌──────────────────────────────────────────────────────────────────────────────────────┐
│ ◧ Admin   Dashboard  Spaces  Media  Users  Appearance  Settings  Backups   [Avatar ▾]│
├───────────────────┬──────────────────────────────────────────────────────────────────┤
│ Tutorials      ⚙  │ ● Unpublished changes   Saved ✓        [Preview] [History] [⋯]   │
│ [+ New page]      │                                     [Schedule ▾] [ Publish  ]    │
│ ⠿ Getting started │ ─────────────────────────────────────────────────────────────── │
│ ⠿ Linux           │  Title: File permissions explained                               │
│ ⠿  ▌Permissions ● │  URL:   /tutorials/linux/permissions   [Edit]                    │
│ ⠿   Processes  ✎  │  Description: How rwx, chmod and umask…                          │
│ ⠿ Networking   ◷  │  Tags: [linux ✕] [basics ✕] [+ add]                              │
│                   │ ─────────────────────────────────────────────────────────────── │
│ ● published       │  ⠿ ## Overview                                                   │
│ ✎ draft           │     Body text…  ┌[B][I][S][</>][🔗][▆]┐  (toolbar on selection)  │
│ ◷ scheduled       │  ⠿ /cal                                                          │
│ ● changes         │     ┌──────────────────────┐                                     │
│ (keyboard: select │     │ ⓘ Callout            │  (slash menu, fuzzy, ↑↓ ↵)          │
│  + Alt+↑↓←→ to    │     │ ▸ Expandable/spoiler │                                     │
│  move and nest)   │     └──────────────────────┘                                     │
└───────────────────┴──────────────────────────────────────────────────────────────────┘
```

**Setup wizard**

```
┌────────────────────────────────────────────────────────────┐
│                    ◧  Let's set up your site                │
│                                                            │
│   ▌1 Welcome   2 Your account   3 Starter content   4 Look  │
│   ──────────────────────────────────────────────────────── │
│   Site name           [ My Docs                        ]    │
│   Short description   [ Notes, tutorials and writeups  ]    │
│   Language            [ English ▾ ]                         │
│                                                            │
│                                         [ Continue → ]      │
└────────────────────────────────────────────────────────────┘
 Step 2: password with a strength meter: ▮▮▮▯ "Good: add a few more words to make it strong"
 Step 3: three radio cards with a one-line description of each
 Step 4: accent swatches + custom picker, Light/Dark/System, live mini preview of a page
 Done:   "Your site is ready" + checklist + [Go to your dashboard]
```

### 5.6 Copy rules (summary)

- Write in sentence case.
- Use the same verb on the button and its toast: Publish → "Published", Save → "Saved", Restore → "Restored".
- Avoid jargon in the admin: "Your site is running", not "Container healthy"; "Not enough disk space (1.2 GB left)", not "ENOSPC".

---

## 6. Installer flow (exact text)

`✓` is green, `✗` is red, `!` is yellow and `?` is a question. Defaults are shown in brackets; pressing Enter accepts the default.

```
  docsite installer  v0.1.0
  This will install docsite on this server. It takes about 5 minutes.

Checking your server
  ✓ Running as root
  ✓ Ubuntu 24.04 (amd64)
  ✓ Memory: 1.9 GB
  ! Your server has less than 2 GB of memory and no swap space.
    Swap lets the server use disk space when memory runs out, which prevents crashes.
  ? Create a 2 GB swap file now? [Y/n]
  ✓ Swap file created (2 GB)
  ✓ Disk space: 18 GB free
  ✓ Ports 80 and 443 are free
  ✓ Internet connection works
```

**Example failures.** Each one prints the problem, then what to do, then exits 1:

```
  ✗ Port 80 is already in use by "nginx".
    docsite needs ports 80 and 443 to get a free HTTPS certificate.
    To fix it: stop the other web server with   sudo systemctl disable --now nginx
    Already using nginx on purpose? See: https://github.com/[repo]/blob/main/docs/reverse-proxy.md

  ✗ Only 4.1 GB of disk space is free. docsite needs at least 5 GB.
    To fix it: delete unused files, or resize the disk in your hosting provider's control panel.

  ✗ This system (CentOS 7) isn't supported.
    docsite supports Ubuntu 22.04, Ubuntu 24.04 and Debian 12.
    Most hosting providers let you reinstall the server with Ubuntu 24.04 in a few clicks.

  ✗ This script must be run as root.
    To fix it: run the same command again with sudo in front, as shown in the guide.
```

**Docker:**

```
Installing Docker
  ✓ Docker is not installed yet, installing it from docker.com (about 1 minute)
  ✓ Docker 27.x installed
```

If Docker is already installed, this prints only `✓ Docker is already installed (27.3)`.

**Questions:**

```
A few questions

  ? Your domain name (for example docs.example.com)
    Leave it empty to test with this server's IP address instead.
    > docs.example.com

  ? Your email address
    Only used by Let's Encrypt to warn you if your HTTPS certificate has a problem.
    > me@example.com

  ? Turn on the firewall? It will allow SSH, HTTP and HTTPS and block everything else. [Y/n]

  ? Make a backup automatically every day? (14 are kept) [Y/n]
```

If the domain is left empty:

```
  ! No domain given. Your site will be at http://203.0.113.7 without HTTPS.
    This is fine for trying docsite out, but don't use it for a real site:
    passwords would travel unencrypted. You can add a domain later with
      sudo docsite domain docs.example.com
  ? Continue without a domain? [y/N]
```

**DNS check:**

```
Checking your domain
  ✓ docs.example.com points to this server (203.0.113.7)
```

On mismatch:

```
  ✗ docs.example.com doesn't point to this server yet.
      It points to:    198.51.100.20        (or: "nothing yet")
      This server is:  203.0.113.7

    To fix it, open your domain's DNS settings (at the company where you bought the
    domain) and add this record:

      Type   Name    Value          TTL
      A      docs    203.0.113.7    Auto (or 300)

    For a domain without a prefix (example.com), use @ as the Name.
    Changes usually work within 5–30 minutes, sometimes longer.
    Guide: https://github.com/[repo]/blob/main/docs/dns.md

  ? What would you like to do?
      1) Wait and check again every 30 seconds (press Ctrl+C to stop)   [default]
      2) Continue anyway (HTTPS will start working once DNS is correct)
      3) Quit and run the installer again later
```

**Setup:**

```
Setting up docsite
  ✓ Created /opt/docsite
  ✓ Generated secure secret keys
  ✓ Firewall on (SSH, HTTP and HTTPS allowed)
  ✓ Downloaded docsite 0.1.0
  ✓ Started docsite
  ✓ Your site is running
  ✓ HTTPS certificate ready
```

If the health check has not passed within 120 s:

```
  ✗ docsite didn't start within 2 minutes.
    Here are the last lines of its log:
      …(last 15 lines)…
    To try again:          sudo docsite restart
    To get help, open an issue and paste the output of:   sudo docsite status
```

If there is no certificate after 90 s, the installer warns but doesn't fail: `! HTTPS isn't ready yet. This usually means DNS isn't correct yet. It will keep trying by itself.`

**Final box:**

```
  ┌──────────────────────────────────────────────────────────────────────┐
  │  ✓ docsite is installed                                               │
  │                                                                      │
  │  Your site:   https://docs.example.com                               │
  │                                                                      │
  │  Next, open this link to finish setup in your browser.               │
  │  It works once, and only for you:                                    │
  │  https://docs.example.com/setup?token=k3J9…x2Q                        │
  │                                                                      │
  │  Your data:      /opt/docsite/data                                   │
  │  Your backups:   /opt/docsite/backups                                │
  │                                                                      │
  │  Useful commands:                                                    │
  │    sudo docsite status    is everything OK?                          │
  │    sudo docsite update    install the newest version safely          │
  │    sudo docsite help      all commands, explained                    │
  └──────────────────────────────────────────────────────────────────────┘
```

The setup link can be shown again with `sudo docsite setup-link` until setup is complete. This is a small addition to the command table.

**Running it again** (`/opt/docsite/.env` already exists):

```
  docsite is already installed on this server (version 0.1.0, https://docs.example.com).
  ? What would you like to do?
      1) Repair: check everything and restart (keeps all your content)   [default]
      2) Change settings: domain, email, firewall, backups
      3) Update to the newest version
      4) Quit
```

**Flags:** `--domain`, `--email`, `--yes` (accept all defaults; also fails instead of waiting on DNS), `--no-firewall`, `--no-backups`, `--version X.Y.Z` and `--help`. When stdin is not a terminal (`curl | bash`), questions are read from `/dev/tty`. If there is no TTY and `--yes` isn't given, the installer stops with a message showing the flags to use.

**Files written to `/opt/docsite/`:**
- `docker-compose.yml`, `Caddyfile`
- `.env` (mode 600): `DOCSITE_VERSION`, `DOMAIN`, `ACME_EMAIL`, `APP_SECRET`, `SETUP_TOKEN`, `COMPOSE_PROFILES=caddy`
- `data/`, `backups/`

**Update and rollback (`docsite update`):**
1. Take a `pre-update` backup.
2. Record the current version.
3. Pull the new version and restart.
4. Wait for `/healthz`, up to 120 s.
5. If it is unhealthy: put the old version back **and restore the pre-update backup**. Migrations only move forward, so the old app can't read a newer DB. Then restart and say plainly what happened.

**Running behind an existing proxy:** setting `BUNDLED_PROXY=false` removes the `caddy` compose profile and publishes the app on `127.0.0.1:3000`. `TRUST_PROXY` controls the client IP used for rate limiting.

---

## 7. Phase order

The phase order is unchanged from spec section 15. After you approve this plan, I'll start Phase 1 (foundation and CI).
