# Changelog

All notable changes to PageLet are written down here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and PageLet uses
[Semantic Versioning](https://semver.org/). Each release says whether it
has breaking changes and what to do when upgrading.

## [Unreleased]

## [0.1.0] - 2026-12-08

The first public release.

### Added

- One-command installer for Ubuntu and Debian (amd64 and arm64): checks the
  server, installs Docker, asks four questions, and sets up automatic HTTPS
  with Caddy and Let's Encrypt.
- The `pagelet` command for the server: status, update with automatic
  rollback, backup, restore, logs, password reset, domain change, uninstall.
- Browser setup wizard, admin with three roles (owner, admin, editor),
  invites, password reset and email.
- Spaces (public or private) with nested pages, drag-and-drop ordering and
  automatic redirects when a page's address changes.
- Block editor: headings, lists, task lists, code with highlighting, callouts,
  spoilers, images, tables, YouTube and Vimeo videos; autosave, revisions,
  scheduled publishing, preview, Markdown import and export.
- Public site: card layout with feature images, sections sidebar, light and
  dark themes, search (Ctrl+K), tags, table of contents, sitemap, RSS and
  Open Graph tags.
- Media library with safe uploads (images are checked and re-encoded).
- Appearance settings: logo, colours, fonts, home page layout, footer.
- Cookieless visitor statistics, kept on your own server.
- Daily backups, backups before every update, restore from the admin or the
  command line, and whole-site export and import.
- "Update now" button on the System page.

### Upgrading

Sites installed from the `docsite` release candidates (0.1.0-rc.1 to rc.6)
need a fresh install, because the project was renamed. Make a backup on the
old server, install PageLet, then restore the backup:
see [Moving to a new server](docs/moving.md).

[Unreleased]: https://github.com/CH4M0D/PageLet/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/CH4M0D/PageLet/releases/tag/v0.1.0
