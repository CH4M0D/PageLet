# Troubleshooting and FAQ

Start with this on the server. It checks everything and says what's wrong:

```bash
sudo pagelet status
```

`sudo pagelet logs` shows what PageLet has been doing, newest at the bottom.

## During installation

### "doesn't point to this server yet"

Your domain's DNS record is missing, wrong, or not updated yet. The
installer shows the exact record to add; see [DNS](dns.md). Changes usually
work within 5–30 minutes, sometimes up to a few hours. Choose _Wait and
check again_, or _Continue anyway_: HTTPS starts working by itself once DNS
is right.

If you use Cloudflare, set the record to **DNS only** (grey cloud) until the
site works.

### "Port 80 is already in use"

Another web server (often nginx or Apache) is running. On a fresh server
you can turn it off:

```bash
sudo systemctl disable --now nginx     # or apache2
```

then run the installer again. If you need that web server, read
[Running behind your own reverse proxy](reverse-proxy.md) instead.

### "This system isn't supported"

PageLet supports Ubuntu 22.04, 24.04 and 26.04 and Debian 12 and 13. Most
providers can reinstall a server with Ubuntu 24.04 in a few clicks.

### "Only N GB of disk space is free"

PageLet needs at least 5 GB free. Delete unused files, or resize the disk in
your provider's control panel.

### The installer can't ask questions

If you ran `curl … | sudo bash`, the script can't read your answers. Use
the two-line form from [Installing](installing.md): download, then
`sudo bash install.sh`.

## After installation

### The browser says the connection isn't secure

The HTTPS certificate isn't ready. This almost always means DNS doesn't
point at the server yet, or ports 80/443 are blocked by a firewall at your
provider (some have one in their control panel, separate from the server's).
`sudo pagelet status` shows whether the certificate is ready. Once DNS is
right, it's fetched within a minute or two by itself.

### The site doesn't load at all

```bash
sudo pagelet status
sudo pagelet restart
```

If it still doesn't start, `sudo pagelet logs` shows why. Open an issue with
the output of `sudo pagelet status` if you're stuck.

### I forgot my password

On the sign-in page, _Forgot your password?_ sends a reset link if email is
set up. Otherwise, on the server:

```bash
sudo pagelet reset-password you@example.com
```

### "Too many wrong passwords"

After 5 wrong passwords in 15 minutes, the account is locked for 15 minutes.
Wait, then try again (or reset the password).

### I lost the setup link

```bash
sudo pagelet setup-link
```

### The server runs out of memory

PageLet uses about 130 MB and Caddy about 40 MB, but Docker and the system
need some too. On a
1 GB server, make sure there's swap: the installer offers to create it, and
running the installer again (_Repair_) offers it again. `free -h` shows the
memory and swap. If it keeps happening, move to a 2 GB plan.

### The disk is full

The System page and `sudo pagelet status` show the free space. The usual
cause is many backups or large images:

- Delete old backups you don't need (Backups screen), after downloading
  any you want to keep.
- Lower _How many daily backups to keep_.
- Clean up Docker's old downloads: `sudo docker image prune -a`.
- Or make the disk bigger in your provider's control panel.

### An update failed

Nothing is lost: PageLet went back to the previous version and restored the
backup taken just before. The System page (or the terminal) says what
happened. Try again later, and open an issue with the output of
`sudo pagelet status` if it keeps failing.

### Emails don't arrive

Use **Settings → Email → Send a test email** and read the error it shows.
Check the spam folder. Many providers need an _app password_, and only let
you send from your own address.

### My site shows up in Google but I don't want it to

**Settings → Search engines → Hide this site from search engines.** For
pages only your team should read, use a private space instead.
