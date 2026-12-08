# Updating

New versions bring fixes and features. Updating is safe: a backup is made
first, and if the new version doesn't start, PageLet goes back to the
version you had, with your data as it was.

## Update now (from the admin)

When a new version is available, the dashboard and **System** page say so.
Owners see an **Update now** button on the System page:

![The System page](images/system.png)

1. Press **Update now**, and enter your password.
2. Keep the page open. It shows the progress, and reloads when the update is
   done (usually 1–3 minutes). The site restarts near the end.

## Update from the server

```bash
sudo pagelet update
```

It shows each step:

1. makes a backup (kind: _Before an update_),
2. downloads the new version,
3. restarts PageLet and waits for it to be healthy,
4. if it isn't healthy within 2 minutes: puts the previous version back and
   restores the backup, then tells you plainly what happened.

To install a specific version: `sudo pagelet update --version 0.2.0`.

## Release notes

Each release's changes, and anything to do when upgrading, are on the
[releases page](https://github.com/CH4M0D/pagelet/releases) and in
[CHANGELOG.md](../CHANGELOG.md).

## If "Update now" isn't there

- Only **owners** see the button.
- The site checks GitHub for new versions once a day (you can turn this
  off on the System page). **Check now** on the System page checks straight away.
- On a site installed by hand (without the installer), the button can't
  run: use `sudo pagelet update`, or your own Docker commands.
