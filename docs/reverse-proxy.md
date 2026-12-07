# Running behind your own reverse proxy

docsite comes with Caddy, which gets HTTPS certificates by itself. If your
server already runs a web server (Nginx, Traefik, Apache) or you use a
Cloudflare Tunnel, turn the bundled Caddy off and point your proxy at
docsite instead.

## 1. Turn off the bundled Caddy

Install docsite as usual, then edit `/opt/docsite/.env` (as root) and set:

```bash
COMPOSE_PROFILES=
PUBLIC_URL=https://docs.example.com
```

Apply it:

```bash
cd /opt/docsite && sudo docker compose up -d --remove-orphans
```

docsite now listens on `127.0.0.1:3000` only: reachable from this server,
not from the internet. To use another port, add `APP_PORT=3100` to `.env`.

The installer stops if ports 80 and 443 are taken. To install next to a
web server that already uses them, stop it for the few minutes the installer
runs, or install by hand with `docker compose` (see `deploy/` in the
repository).

## 2. Point your proxy at it

Your proxy must pass the visitor's address in `X-Forwarded-For` and the
scheme in `X-Forwarded-Proto`, and allow large uploads (site imports can be
up to 2 GB).

**Nginx**

```nginx
server {
    listen 443 ssl;
    server_name docs.example.com;
    # ssl_certificate … (as for your other sites)

    client_max_body_size 2g;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

**Caddy (your own)**

```
docs.example.com {
    reverse_proxy 127.0.0.1:3000
}
```

**Traefik**: route the host to `http://127.0.0.1:3000`, or attach the `app`
service to Traefik's network and use port 3000.

**Cloudflare Tunnel**: add a public hostname pointing at
`http://localhost:3000`.

## Visitor addresses

docsite trusts `X-Forwarded-For` because it only accepts connections from
this machine. Rate limits (for example on sign-in) use that address, so make
sure your proxy sets it to the real visitor address, not passes on whatever
the visitor sent.
