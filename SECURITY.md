# Security policy

PageLet runs on people's own servers and holds their content and accounts,
so security reports are very welcome. Thank you for taking the time.

## Reporting a vulnerability

**Please don't open a public issue for a security problem.** Report it
privately instead:

1. Go to the [Security tab](https://github.com/CH4M0D/pagelet/security) of
   this repository.
2. Choose **Report a vulnerability**. This opens a private advisory that only
   you and the maintainers can see.

Include what you can: the version (shown on the admin's System page, or by
`sudo pagelet version`), the steps to reproduce, what an attacker could do,
and any proof of concept. A rough report is better than none.

## What happens next

- You'll get an answer within **7 days**, usually sooner.
- We'll confirm the problem, agree on a fix and a release date with you, and
  keep you updated.
- The fix ships in a new release, and the advisory is published after
  people have had time to update. You're credited unless you'd rather not
  be.

## Supported versions

Security fixes go into the newest release. PageLet updates in place
(`sudo pagelet update`, or **Update now** on the System page), so please
make sure you're on the latest version before reporting.

## Scope

In scope: the PageLet app, its Docker image, `install.sh`, the `pagelet`
command and the files in `deploy/`.

Out of scope: problems that need an attacker to already have root on the
server or the owner's password, missing hardening on servers PageLet didn't
set up, and denial of service by sheer traffic volume.
