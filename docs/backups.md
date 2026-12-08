# Backups and restore

A backup holds **everything**: pages and their history, settings, accounts
and images, in one `.tar.gz` file.

![The Backups screen](images/backups.png)

## Automatic backups

If you said yes during installation, PageLet makes a backup **every day**
and keeps the newest 14. Change this under **Backups → Automatic backups**.

PageLet also makes a backup by itself:

- **before every update** (so a failed update can be undone),
- **before the database is upgraded** to a new version, and
- **before a restore** (so a restore can be undone too).

These extra backups are kept until you delete them.

## Making one now

**Backups → Create backup now**, or on the server:

```bash
sudo pagelet backup
```

It takes a few seconds (longer with many images), and the site keeps
working meanwhile.

## Keep a copy somewhere else

Backups are stored on the same server, in `/opt/pagelet/backups`. If the
server itself is lost, so are they. Every so often, **Download** a backup
from the Backups screen and keep it on your computer or in cloud storage.

From your own computer you can also copy one with `scp`:

```bash
scp root@203.0.113.7:/opt/pagelet/backups/pagelet-20261208-030000-auto.tar.gz .
```

## Restoring

Restoring puts **everything** back as it was when the backup was made. Pages,
images, settings and accounts changed since then are replaced.

**From the admin** (owners only): **Backups**, press **Restore…** next to the
backup, check the details, enter your password and confirm. The site
restarts and is back in about a minute. You may need to sign in again, with
your password as it was when the backup was made.

**On the server:**

```bash
sudo pagelet restore pagelet-20261208-030000-auto.tar.gz
```

Run `sudo pagelet restore` without a file name to see the newest backups.

Either way, a backup of the site as it is right now is made first, so you
can go back if you picked the wrong one.

## Restoring a backup from another server

Copy the file to the new server, then give its path:

```bash
scp pagelet-20261208-030000-auto.tar.gz root@NEW-SERVER:/root/
sudo pagelet restore /root/pagelet-20261208-030000-auto.tar.gz
```

See [Moving to a new server](moving.md) for the whole move.

## Backups and versions

A backup made by a newer version of PageLet can't be restored on an older
one: update the older site first. Backups from older versions restore fine,
and are upgraded as they're restored.
