# First steps

## The setup wizard

The setup link from the installer opens a short wizard. It works once, and
only with the link.

![The first step of the setup wizard](images/setup.png)

1. **Welcome:** your site's name, a one-sentence description and the
   language. All of this can be changed later.
2. **Your account:** the **owner** account. It can do everything, including
   restoring backups. Use a strong password: a few unrelated words work well.
3. **Starter content:** start empty, or with examples you can edit or
   delete: a small product manual that shows every kind of block, or a
   tutorial series with CTF writeups.
4. **Look:** an accent colour for links and buttons, and whether the site
   is light, dark, or follows each reader's device.

Then you're signed in to the admin.

## The admin

The admin is at `/admin` on your site (for example
`https://docs.example.com/admin`).

![The admin dashboard, with visitor numbers at a glance](images/dashboard.png)

| Menu           | What it's for                                                               |
| -------------- | --------------------------------------------------------------------------- |
| **Dashboard**  | Visitors at a glance, and a short "Getting started" list (you can close it) |
| **Spaces**     | Your sections and their pages: create, reorder, publish                     |
| **Media**      | Every image you've uploaded                                                 |
| **Statistics** | Visitors, pages, sources, countries and searches                            |
| **Users**      | Invite people and choose what they can do                                   |
| **Appearance** | Logo, colours, fonts, home page and footer                                  |
| **Settings**   | Name, language, time zone, search engines, uploads, email                   |
| **Backups**    | Backups, restoring, and moving your site                                    |
| **System**     | Version, health, disk space and updates                                     |

**View site** (top right) opens the public site. You stay signed in, so you
can also see private spaces there.

## Spaces and pages

Content is organised in **spaces** (shown to readers as sections), each with
a tree of **pages**. Pages can have pages inside them, which gives nested
addresses like `https://docs.example.com/guides/install/linux`.

![A space's page tree in the admin](images/pages-tree.png)

- **New space:** Spaces → _New space_. A space is **public** (anyone can
  read it) or **private** (only people signed in to your site).
- **New page:** open a space and choose _New page_, then pick where it goes.
- **Reorder:** drag pages in the tree, or use the arrow buttons.
- If you change a published page's address, the old address keeps working:
  readers are sent to the new one automatically.

## Your first page

Open a page to edit it, write something, and press **Publish**. Readers only
see what you've published; everything else is a draft. See
[Writing pages](writing-pages.md) for the editor.

## Next

- Give the site your [logo and colours](appearance.md).
- [Invite people](users.md) to help.
- Check that [backups](backups.md) work, and download one to keep elsewhere.
