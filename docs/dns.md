# Pointing your domain to your server (DNS)

Before PageLet can get an HTTPS certificate, your domain has to lead to your
server. You do this once, at the company where you bought the domain (your
"registrar", or a DNS service such as Cloudflare if you moved it there).

## What you need

- Your server's IP address. Your hosting provider shows it in its control
  panel, and the installer prints it too (for example `203.0.113.7`).
- The address you want for your site: either a sub-domain such as
  `docs.example.com`, or the domain itself, `example.com`.

## Add an A record

1. Sign in at your domain company and open the DNS settings for your domain.
   They may be called "DNS", "DNS records", "Zone editor" or "Manage DNS".
2. Add a new record:

   | Type | Name   | Value (or "Points to") | TTL           |
   | ---- | ------ | ---------------------- | ------------- |
   | A    | `docs` | `203.0.113.7`          | Auto (or 300) |
   - For `docs.example.com`, the name is `docs`.
   - For `example.com` itself, the name is `@`.
   - Use your own server's IP address as the value.

3. Save. If there is already an A record with the same name, change it
   instead of adding a second one.

## How long it takes

Usually 5 to 30 minutes, sometimes a few hours. The installer can wait and
check every 30 seconds for you. To check yourself, run this on your server:

```bash
getent hosts docs.example.com
```

When it shows your server's IP address, it works.

## Common problems

- **It shows a different address.** An old record is still there: change or
  delete it. Some companies also add a "parking" record when you buy a
  domain; remove it.
- **Cloudflare:** set the record to "DNS only" (grey cloud) while installing.
  PageLet gets its own certificate. You can turn the proxy on afterwards with
  the SSL mode set to "Full (strict)".
- **IPv6:** if you add an AAAA record, it must be your server's IPv6 address
  too, or some visitors won't reach the site. Without one, everything still
  works over IPv4.

Already installed with a different domain, or without one? Change it any
time with:

```bash
sudo pagelet domain docs.example.com
```
