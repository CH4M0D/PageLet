# Getting a server and a domain

PageLet runs on a server you rent (a "VPS", virtual private server) and is
reached through a domain you own. This guide explains what to get. You only
do it once.

## The server

Any VPS provider works: there are many, large and small, and most have a
plan that fits. Look for:

|              | Minimum      | Recommended                                |
| ------------ | ------------ | ------------------------------------------ |
| Memory (RAM) | 1 GB         | 2 GB                                       |
| Processor    | 1 vCPU       | 1–2 vCPU                                   |
| Disk         | 10 GB        | 20 GB or more if you'll upload many images |
| System       | Ubuntu 24.04 | Ubuntu 24.04                               |

Ubuntu 22.04 and 26.04, and Debian 12 and 13, also work, on 64-bit Intel/AMD
(amd64) or ARM (arm64) servers. A plan like this usually costs about as much
as a coffee or two a month.

When you create the server, the provider asks a few things:

- **Image or operating system:** choose **Ubuntu 24.04**.
- **Region:** close to your readers.
- **Login:** an SSH key is safest; a password works too. Keep whatever you
  choose somewhere safe.

When it's ready, the provider shows the server's **IP address**, such as
`203.0.113.7`. Write it down: you'll need it for the domain.

> **Use a fresh server.** PageLet needs ports 80 and 443 to itself (for
> HTTPS). If the server already runs a website, read
> [Running behind your own reverse proxy](reverse-proxy.md) first.

## The domain

You need a domain (`example.com`) from a domain registrar. You can use the
whole domain for your docs, or a **sub-domain** such as `docs.example.com`,
which is free once you own `example.com`.

Next: [point the domain at your server](dns.md). It takes a few minutes to
set up, and sometimes up to an hour before it works everywhere, so do it
before installing.

## Connecting to your server

To install PageLet you type a few commands on the server, through **SSH**:

- **Windows 10 and 11, macOS and Linux** have SSH built in. Open Terminal
  (on Windows: _Windows Terminal_ or _PowerShell_) and type:

  ```bash
  ssh root@203.0.113.7
  ```

  using your server's IP address. Some providers give you a user such as
  `ubuntu` instead of `root`: use `ssh ubuntu@203.0.113.7`.

- Many providers also have a **web console** in their control panel, which
  works the same way.

The first time, SSH asks whether you trust the server: type `yes`. Then
you're in, and ready for [Installing](installing.md).
