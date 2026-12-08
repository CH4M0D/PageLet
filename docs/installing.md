# Installing

Before you start, you need:

- a server with Ubuntu or Debian ([Getting a server](getting-a-server.md)),
- your domain pointing at it ([DNS](dns.md)), and
- to be connected to the server with SSH.

It takes about 5 minutes.

## 1. Run the installer

Copy these two lines into the server's terminal, one at a time, and press
Enter after each:

```bash
curl -fsSL https://raw.githubusercontent.com/CH4M0D/PageLet/main/install.sh -o install.sh
sudo bash install.sh
```

The first line downloads the installer; the second runs it. If you're
logged in as `root`, `sudo` isn't needed, but it does no harm.

## 2. The server check

The installer looks at your server first:

```text
Checking your server
  ✓ Running as root
  ✓ Ubuntu 24.04 (amd64)
  ✓ Memory: 1.9 GB
  ! Your server has less than 2 GB of memory and no swap space.
    Swap lets the server use disk space when memory runs out, which prevents crashes.
  ? Create a 2 GB swap file now? [Y/n]
  ✓ Disk space: 18 GB free
  ✓ Ports 80 and 443 are free
  ✓ Internet connection works
```

Questions show the default in brackets: `[Y/n]` means pressing **Enter**
answers yes. If a check fails, the installer says what's wrong and how to
fix it, then stops. Fix it and run `sudo bash install.sh` again: it's safe
to run as often as you like. [Troubleshooting](troubleshooting.md) covers
the common ones.

## 3. Docker

PageLet runs in Docker. If it isn't installed yet, the installer installs
it from docker.com, which takes about a minute.

## 4. Four questions

```text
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

- **Domain:** type it without `https://`. Leaving it empty gives you a test
  site at `http://<server IP>`, without HTTPS. Fine for trying PageLet, but
  don't use it for a real site: passwords would travel unencrypted. You can
  add a domain later with `sudo pagelet domain docs.example.com`.
- **Email:** Let's Encrypt, which provides the free HTTPS certificate,
  writes to it only if something is wrong with your certificate.
- **Firewall:** say yes unless you know you need other ports open.
- **Daily backups:** say yes. You can change this later in the admin.

## 5. The domain check

The installer checks that your domain points at this server:

```text
Checking your domain
  ✓ docs.example.com points to this server (203.0.113.7)
```

If it doesn't yet, it shows exactly which DNS record to add, and offers to
wait and check every 30 seconds. DNS changes usually work within 5–30
minutes. See [Pointing your domain to your server](dns.md).

## 6. Done

```text
Setting up PageLet
  ✓ Created /opt/pagelet
  ✓ Generated secure secret keys
  ✓ Firewall on (SSH, HTTP and HTTPS allowed)
  ✓ Downloaded PageLet 0.1.0
  ✓ Started PageLet
  ✓ Your site is running
  ✓ HTTPS certificate ready
```

At the end there's a box with your site's address and a **setup link**:

```text
  ✓ PageLet is installed

  Your site:   https://docs.example.com

  Next, open this link to finish setup in your browser.
  It works once, and only for you:
  https://docs.example.com/setup?token=k3J9…x2Q
```

Open the link in your browser and carry on with [First steps](first-steps.md).

Lost the link? Run `sudo pagelet setup-link` to see it again.

## Where things are

|                                    |                                             |
| ---------------------------------- | ------------------------------------------- |
| Your content (database and images) | `/opt/pagelet/data`                         |
| Backups                            | `/opt/pagelet/backups`                      |
| Settings written by the installer  | `/opt/pagelet/.env` (readable by root only) |

You never need to edit these by hand: the admin and the `pagelet` command
do it for you.

## Running the installer again

On a server that already has PageLet, the installer asks what to do:

```text
  PageLet is already installed on this server (version 0.1.0, https://docs.example.com).
  ? What would you like to do?
      1) Repair: check everything and restart (keeps all your content)   [default]
      2) Change settings: domain, email, firewall, backups
      3) Update to the newest version
      4) Quit
```

Your content is never touched by any of these.

## Installing without questions

For scripts and automation, give every answer as an option and add `--yes`:

```bash
sudo bash install.sh --yes --domain docs.example.com --email me@example.com
```

Other options: `--no-firewall`, `--no-backups`, `--version 0.1.0`. Run
`sudo bash install.sh --help` for the full list.
