# syntax=docker/dockerfile:1
#
# The docsite image: Node 24 on Debian slim, running as the unprivileged
# "node" user. Built for amd64 and arm64 by the release workflow.
#
#   docker build -t docsite .
#   docker run -p 3000:3000 -e APP_SECRET=$(openssl rand -hex 32) -v ./data:/data docsite
#
# The installer and `docsite update` copy deploy/ and cli/docsite out of the
# image, so each version brings its own compose file and command.

ARG NODE_IMAGE=node:24-slim

# --- Build: install everything, compile, then keep only what runs ---------
FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
ARG DOCSITE_VERSION=""
RUN if [ -n "$DOCSITE_VERSION" ]; then npm pkg set version="$DOCSITE_VERSION"; fi \
  && npm run build \
  && npm prune --omit=dev --no-audit --no-fund
# Visitor countries for the Statistics screen (DB-IP Lite, CC BY 4.0).
RUN node scripts/fetch-geoip.mjs

# --- Run --------------------------------------------------------------------
FROM ${NODE_IMAGE}
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATA_DIR=/data \
    BACKUP_DIR=/backups \
    DOCSITE_SUPERVISED=true \
    NODE_OPTIONS=--max-old-space-size=256

WORKDIR /app
RUN mkdir -p /data /backups && chown node:node /data /backups
# Code is owned by root and read-only for the app; only /data and /backups are writable.
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/geoip ./geoip
COPY deploy ./deploy
COPY cli ./cli

USER node
EXPOSE 3000
VOLUME ["/data", "/backups"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

CMD ["node", "dist/server.js"]
