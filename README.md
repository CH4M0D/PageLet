<p align="center">
  <img src="docs/images/logo.svg" width="72" height="72" alt="">
</p>

<h1 align="center">PageLet</h1>

<p align="center">
  <strong>Your own documentation site, on your own server, in about 10 minutes.</strong><br>
  Write in a friendly block editor. Readers get a fast site with search, dark mode and no tracking.
</p>

<p align="center">
  <a href="https://github.com/CH4M0D/PageLet/releases"><img src="https://img.shields.io/github/v/release/CH4M0D/PageLet?include_prereleases&label=release&color=0f6e74" alt="Latest release"></a>
  <a href="https://github.com/CH4M0D/PageLet/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/CH4M0D/PageLet/ci.yml?branch=main&label=tests" alt="Tests"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-0f6e74" alt="MIT license"></a>
  <img src="https://img.shields.io/badge/Docker-amd64%20%7C%20arm64-2496ED?logo=docker&logoColor=white" alt="Docker image for amd64 and arm64">
  <img src="https://img.shields.io/badge/Node.js-24-5FA04E?logo=nodedotjs&logoColor=white" alt="Node.js 24">
</p>

<p align="center">
  <a href="#-install">Install</a> ·
  <a href="#-features">Features</a> ·
  <a href="#-screenshots">Screenshots</a> ·
  <a href="#-documentation">Documentation</a> ·
  <a href="#-roadmap">Roadmap</a>
</p>

<p align="center">
  <img src="docs/images/showcase/hero.png" alt="The home page of a PageLet site with sections on the left and pages as cards, and the same site on a phone">
</p>

## 🚀 Install

On a fresh Ubuntu or Debian server, with your domain [pointed at it](docs/dns.md):

```bash
curl -fsSL https://raw.githubusercontent.com/CH4M0D/PageLet/main/install.sh -o install.sh
sudo bash install.sh
```

The installer checks your server, installs Docker, asks four questions
(domain, email, firewall, daily backups) and sets up HTTPS for you. At the
end it gives you a link to finish setup in your browser. No files to edit.

**New to servers?** Start with [Getting a server and a domain](docs/getting-a-server.md),
then follow [Installing](docs/installing.md) step by step.

## 📋 Requirements

- A server (VPS) with **Ubuntu 22.04, 24.04 or 26.04, or Debian 12 or 13**,
  on 64-bit Intel/AMD or ARM.
- **1 GB of memory** or more (2 GB recommended; the installer offers to add
  swap on small servers). PageLet uses about 130 MB, plus about 40 MB for
  Caddy (measured on 0.1.0: 128 MiB for the app after 400 page views).
- **5 GB of free disk space**, more if you have many images.
- A domain or sub-domain, such as `docs.example.com`, and ports 80 and 443 free.

## ✨ Features

<table>
  <tr>
    <td width="33%" valign="top">
      <h3>✍️ Easy to write</h3>
      A block editor anyone can use. Autosave, version history and scheduled publishing.
    </td>
    <td width="33%" valign="top">
      <h3>⚡ Fast to read</h3>
      Instant search, light and dark themes, works on phones and without JavaScript.
    </td>
    <td width="33%" valign="top">
      <h3>🛡️ Simple to run</h3>
      Automatic HTTPS, daily backups, one-click updates with automatic rollback.
    </td>
  </tr>
</table>

**Writing**

- Block editor with headings, lists, task lists, tables, images, YouTube and
  Vimeo videos, code with syntax highlighting, callouts (note, tip,
  warning, danger) and expandable sections. Type `/` to add a block.
- Autosave, version history with one-click restore, preview, and
  scheduled publishing.
- Feature images for page cards (transparent PNGs blend with light and dark).
- Import and export Markdown, and export the whole site as a .zip.

**Reading**

- Card layout for the home page, sections and tags; sections in a sidebar.
- Fast search (Ctrl+K), table of contents, tags, light and dark themes.
- Works on phones, and without JavaScript.
- Sitemap, RSS feed and link previews for social media.
- Public or private sections (private ones are only for your team).

**Running it**

- Automatic HTTPS, a firewall, and daily backups (14 kept).
- **Update now** button in the admin, with a backup first and an automatic
  rollback if the new version doesn't start.
- Restore any backup from the admin or with one command.
- Invite people as owner, admin or editor, with or without email.
- Visitor statistics without cookies, kept on your own server.
- Logo, colours, fonts, home page layout and footer, with a live preview.

## 📸 Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/images/showcase/page-dark.png" alt="A page in dark mode, with a code block and a danger box"><p align="center"><sub><b>Pages in dark mode</b></sub></p></td>
    <td width="50%"><img src="docs/images/showcase/editor.png" alt="The block editor, with a feature image above the title"><p align="center"><sub><b>The block editor</b></sub></p></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/showcase/dashboard.png" alt="The dashboard with visitors, page views, a chart and a world map"><p align="center"><sub><b>Visitor statistics, without cookies</b></sub></p></td>
    <td width="50%"><img src="docs/images/showcase/appearance.png" alt="The Appearance screen with a live preview"><p align="center"><sub><b>Appearance, with a live preview</b></sub></p></td>
  </tr>
</table>

## 📚 Documentation

| For people running a site                                 |                                                           |
| --------------------------------------------------------- | --------------------------------------------------------- |
| [Getting a server and a domain](docs/getting-a-server.md) | What to buy, and what it costs                            |
| [Pointing your domain to your server](docs/dns.md)        | The one DNS record you need                               |
| [Installing](docs/installing.md)                          | Every question the installer asks, explained              |
| [First steps](docs/first-steps.md)                        | Setup wizard, the admin, your first page                  |
| [Writing pages](docs/writing-pages.md)                    | The editor, publishing, history, Markdown                 |
| [Appearance](docs/appearance.md)                          | Logo, colours, fonts, home page, footer                   |
| [Users](docs/users.md)                                    | Inviting people, roles, passwords, email                  |
| [Backups and restore](docs/backups.md)                    | Automatic backups, downloading, restoring                 |
| [Updating](docs/updating.md)                              | Update now, and what happens if it fails                  |
| [Moving to a new server](docs/moving.md)                  | Take your whole site with you                             |
| [Troubleshooting](docs/troubleshooting.md)                | DNS, ports, certificates, forgotten passwords, full disks |
| [Uninstalling](docs/uninstalling.md)                      | Removing PageLet, with or without your data               |
| [Running behind your own proxy](docs/reverse-proxy.md)    | Nginx, Traefik, Cloudflare Tunnel                         |
| [Visitor statistics and privacy](docs/privacy.md)         | Exactly what is counted                                   |

For contributors: [Contributing](CONTRIBUTING.md), [Architecture](docs/dev/architecture.md),
[Local setup](docs/dev/local-setup.md), [Making a release](docs/dev/releasing.md).

## 🧰 The `pagelet` command

Everything on the server is one command away. Run `sudo pagelet help` for the list.

```text
sudo pagelet status            Is everything OK? Version, address, backups, disk space.
sudo pagelet update            Install the newest version (backup first, rollback if it fails).
sudo pagelet backup            Make a backup now.
sudo pagelet restore <file>    Put a backup back.
sudo pagelet logs              What PageLet has been doing.
sudo pagelet reset-password <email>
sudo pagelet domain <domain>   Move the site to another domain.
```

## 🗺️ Roadmap

These are planned but not in 0.1.0:

- **More languages.** The interface is ready for translation (all text is in
  one file, and the layout supports right-to-left scripts), but only English
  ships today. [Adding a translation](docs/dev/adding-a-translation.md) explains how to help.
- **Sign in with Google, GitHub or SSO.** Accounts use passwords for now;
  single sign-on needs more setup than most small sites want.
- **A page picker for links.** Links to other pages work today by typing the
  page's address (`/guides/install`); a searchable picker will make it easier.
- **Recent edits and scheduled pages on the dashboard.** The dashboard leads
  with visitor statistics in 0.1.0; scheduled pages show their status in each
  space's page tree.
- **Comments and reader feedback** on pages.
- **More blocks** such as diagrams and embedded files.

## 📄 License

[MIT](LICENSE). Contributions are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).
Found a security problem? Please report it privately: see [SECURITY.md](SECURITY.md).
