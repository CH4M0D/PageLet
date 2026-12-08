# Local setup

## Requirements

- **Node.js 24** (the version in `.node-version`). With
  [fnm](https://github.com/Schniz/fnm) or nvm: `fnm use`.
- **git**.
- Optional: **Docker**, to build the image; **ShellCheck**, to check the
  bash scripts.

Windows, macOS and Linux all work.

## Run it

```bash
npm ci
npm run dev
```

`npm run dev` rebuilds the browser code and restarts the server whenever a
file changes. The server listens on <http://localhost:3000> and prints a
**setup link** on first start: open it to run the setup wizard. Data is
kept in `./data`; delete that folder to start over.

The setup link's token changes each time the server restarts until setup is
done. To keep it stable, set one:

```bash
SETUP_TOKEN=local-setup-token-1234 npm run dev        # macOS/Linux
$env:SETUP_TOKEN='local-setup-token-1234'; npm run dev # PowerShell
```

Other environment variables are listed, with their defaults, in
`src/config.ts`.

## Checks

```bash
npm run typecheck      # server and browser code
npm run lint           # ESLint and Prettier (npm run format fixes formatting)
npm test               # Vitest: unit and integration tests, about 15 s
npm run test:e2e       # Playwright: builds the browser code, then runs a real browser
```

Before the first e2e run: `npx playwright install chromium`.

Integration tests start the whole app on an in-memory database and talk to
it with `app.inject()`, no network port, so they're fast and can run in
parallel. Helpers are in `tests/helpers/`.

## Building the image

```bash
docker build -t pagelet .
docker run -p 3000:3000 -e APP_SECRET=$(openssl rand -hex 32) -v ./data:/data pagelet
```

## Trying the installer

The installer and the `pagelet` command are bash and need a real Ubuntu or
Debian machine (a VM works well). CI runs the whole installer on a fresh
Ubuntu runner on every push and weekly; see the `installer` job in
`.github/workflows/ci.yml` for how it fakes a domain and tests updates and
rollbacks.

## Database changes

Add a new file in `src/db/migrations/`, numbered after the last one
(`0007_something.sql`). Migrations only move forward: never edit or delete
one that has been released. The runner applies new ones at start-up, after
making a backup.
