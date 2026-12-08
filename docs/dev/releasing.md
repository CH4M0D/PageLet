# Making a release

PageLet follows [Semantic Versioning](https://semver.org/). Releases are
built by GitHub Actions when a version tag is pushed; nothing is built by
hand.

## What a tag does

Pushing a tag like `v0.2.0` runs `.github/workflows/release.yml`, which:

1. builds the Docker image for **amd64 and arm64**, with the version baked in;
2. pushes it to `ghcr.io/ch4m0d/pagelet` as `0.2.0`, `0.2` and `latest`;
3. creates a GitHub Release with that version's section of `CHANGELOG.md`
   as the notes, and `install.sh` attached.

A tag with a suffix (`v0.2.0-rc.1`) is a **release candidate**: the image
gets only its exact version tag (not `latest`), and the GitHub Release is
marked as a pre-release. Sites only offer **Update now** for the release
marked _Latest_, so release candidates reach people only if they ask for
them with `sudo pagelet update --version 0.2.0-rc.1`.

## Checklist

1. **main is green:** CI (including the installer test) passed on the
   commit you'll tag.
2. **CHANGELOG.md:** move the _Unreleased_ items into a new
   `## [0.2.0] - YYYY-MM-DD` section. Say plainly if anything breaks and what
   people should do when upgrading. Update the links at the bottom.
3. **install.sh:** set `INSTALLER_VERSION` to the new version.
4. Commit: `chore(release): 0.2.0`.
5. Tag and push:

   ```bash
   git tag -a v0.2.0 -m "v0.2.0"
   git push origin main v0.2.0
   ```

6. Watch the **Release** workflow. When it's done, check the release page and
   that `docker pull ghcr.io/ch4m0d/pagelet:0.2.0` works.
7. Update a test site with **Update now** (or `sudo pagelet update`) and
   click around.

## Release candidates

For anything risky (migrations, installer or updater changes), tag
`v0.2.0-rc.1` first, install it on a test server
(`sudo pagelet update --version 0.2.0-rc.1`), and only then tag `v0.2.0`.

## If a release is broken

Don't delete or move a published tag: sites may already have it. Fix the
problem and release a new patch version (`v0.2.1`). Sites that updated to
the broken one and failed to start were already rolled back automatically.
