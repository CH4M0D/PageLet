# Moving to a new server

There are two ways to move a site. Pick by what you want to keep.

|                                   | Backup and restore                       | Export and import                                                        |
| --------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------ |
| Pages, images, tags, appearance   | ✓                                        | ✓                                                                        |
| Page history, accounts, passwords | ✓                                        | –                                                                        |
| Settings (email, statistics)      | ✓                                        | –                                                                        |
| Best for                          | Moving the **same site** to a new server | Starting a **new site** from your content, or using your pages elsewhere |

## Moving the same site (backup and restore)

1. **On the old server**, make a fresh backup:

   ```bash
   sudo pagelet backup
   ```

   It prints the file's name.

2. **Install PageLet on the new server** ([Installing](installing.md)). You
   can use the same domain: answer _Continue anyway_ at the domain check
   if it still points at the old server.
3. **Copy the backup across.** From your own computer:

   ```bash
   scp root@OLD-SERVER:/opt/pagelet/backups/pagelet-20261208-120000-manual.tar.gz .
   scp pagelet-20261208-120000-manual.tar.gz root@NEW-SERVER:/root/
   ```

4. **On the new server**, restore it:

   ```bash
   sudo pagelet restore /root/pagelet-20261208-120000-manual.tar.gz
   ```

   You don't need to finish the setup wizard first: the restore brings back
   your accounts.

5. **Point your domain at the new server** ([DNS](dns.md)). HTTPS starts
   working by itself once DNS has updated.
6. When everything works, turn off the old server.

Backups made by `docsite` (PageLet's name during its release candidates)
restore the same way.

## Starting a new site from your content (export and import)

**Backups → Moving your pages to another PageLet site or another tool?**
opens _Import and export_.

- **Export everything** downloads a `.zip`: every page as a Markdown file,
  in folders like your page tree, plus all images, your logo and a
  `site.json` describing your spaces, tags and appearance. Accounts, email
  settings and page history are not included.
- **Import a site** on the new site brings all of that in. The new site's
  name and appearance are replaced by the ones in the file.

The Markdown files also work in other tools: they're plain Markdown with
front matter.
