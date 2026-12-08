# Uninstalling

## Remove PageLet, keep your data

```bash
sudo pagelet uninstall
```

This stops PageLet, removes its containers, the `pagelet` command and the
update helper. Your content and backups stay in `/opt/pagelet/data` and
`/opt/pagelet/backups`, so you can reinstall later and carry on, or copy them
somewhere first.

## Remove everything

**This deletes all your pages, images and backups for good.** Download a
backup first if there's any chance you'll want it. You'll be asked to type
`delete` to confirm.

```bash
sudo pagelet uninstall --delete-data
```

## What stays

- **Docker** stays installed, since other things may use it. To remove it
  too, follow Docker's own instructions for your system.
- **The firewall** (ufw) stays on, allowing SSH, HTTP and HTTPS. Turn it off
  with `sudo ufw disable` if you don't want it.
- **The swap file**, if the installer created one, stays at `/swapfile`.
