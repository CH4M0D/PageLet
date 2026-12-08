# Contributing to PageLet

Thanks for helping. PageLet is for people who want their own docs site
without being server experts, so the bar is: **it works, it's safe, and
someone non-technical can understand every message it shows.**

Before you start something big, open an issue to talk it through. It saves
everyone time.

## Setting up

You need Node.js 24 and git. Docker is only needed to build the image.

```bash
git clone https://github.com/CH4M0D/PageLet.git
cd pagelet
npm ci
npm run dev        # http://localhost:3000, with a setup link in the terminal
```

`npm run dev` restarts the server and rebuilds the browser code when files
change. Data goes to `./data` (delete it to start over). See
[docs/dev/local-setup.md](docs/dev/local-setup.md) for more.

## Checks

All of these run in CI and must pass before a pull request is merged:

```bash
npm run typecheck
npm run lint           # ESLint + Prettier (npm run format fixes formatting)
npm test               # unit and integration tests (Vitest)
npm run test:e2e       # browser tests (Playwright); first run: npx playwright install chromium
shellcheck install.sh cli/pagelet
```

## How the code is organised

Read [docs/dev/architecture.md](docs/dev/architecture.md) first. The rules
that keep the code easy to change:

- **Routes** validate input (Zod), call a service and respond. No SQL, no
  business logic.
- **Services** hold the business logic. They get their dependencies through
  factory functions (`createXService({ ... })`), so tests can pass fakes.
- **Repositories** are the only place SQL lives, and every query is
  parameterised.
- **Templates** (Eta) only display things.
- **Errors** are thrown as `AppError` and turned into a friendly page or JSON
  by one central handler.
- **All text people see** goes through `src/i18n/locales/en.json`. Never
  hard-code an English string in a template or a route.
- **CSS** uses logical properties (`margin-inline-start`, not `margin-left`),
  so right-to-left languages work later.
- **Files** stay focused (aim for under 300 lines). Don't copy logic; share it.
- **Configuration** only comes from environment variables, validated in
  `src/config.ts`. Self-hosters never edit config files.
- **Comments** explain _why_, not _what_. Every module starts with a short
  comment saying what it's for, written for someone new to the code.

## Writing for people

PageLet's users are often not technical. For any text they see:

- Plain English, short sentences, no jargon. "Your site is running", not
  "Service healthy".
- Every error says what went wrong **and what to do about it**.
- Name buttons after what they do ("Publish", "Restore this backup").

## Commits and pull requests

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/):

```
feat(editor): add a quote block
fix(stats): don't count tab icons as broken links
docs: explain moving to a new server
```

Types we use: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`,
`build`, `ci`, `chore`.

Pull request checklist:

- [ ] The checks above pass locally.
- [ ] New behaviour has tests (a bug fix comes with a test that failed before).
- [ ] New text is in `en.json`, in plain English.
- [ ] Database changes are a new migration in `src/db/migrations/` (never edit
      an old one: migrations only move forward).
- [ ] User-facing changes are listed under "Unreleased" in `CHANGELOG.md`.
- [ ] Docs in `docs/` are updated if what people see or do has changed.

## More guides

- [Architecture](docs/dev/architecture.md)
- [Local setup](docs/dev/local-setup.md)
- [Adding a block](docs/dev/adding-a-block.md)
- [Adding a translation](docs/dev/adding-a-translation.md)
- [Making a release](docs/dev/releasing.md)

By contributing, you agree that your work is released under the
[MIT License](LICENSE), and to follow the [Code of Conduct](CODE_OF_CONDUCT.md).
