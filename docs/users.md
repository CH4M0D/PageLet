# Users

**Users** in the admin lists everyone who can sign in, and lets you invite
more people.

![Inviting someone on the Users screen](images/users.png)

## Roles

| Role       | Can                                                           |
| ---------- | ------------------------------------------------------------- |
| **Owner**  | Everything, including restoring backups and updating the site |
| **Admin**  | Content, users, appearance, settings and backups              |
| **Editor** | Write pages and upload images                                 |

The person who set up the site is the first owner. There can be more than
one. You can't change your own role or remove yourself, and only owners can
change other owners. That way a site always has an owner.

Readers don't need an account: public spaces are open to everyone. Private
spaces are readable by anyone signed in, whatever their role.

## Inviting someone

1. **Users → Invite someone.**
2. Optionally enter their email. With an email, only that address can use
   the invite.
3. Pick a role and press **Create invite**.

You get a link to send them by chat or email. It works once and expires in
7 days. If [email is set up](#email), PageLet sends it for you as well.
Invites not yet accepted are listed under _Invites waiting to be accepted_,
where you can cancel them.

The person opens the link, chooses their name and a password, and is signed
in.

## Changing a role, removing someone

In the _People_ list, choose a new role and press **Change role**, or press
**Remove**. Removing someone signs them out everywhere straight away. The
pages and images they made stay on the site.

## Forgotten passwords

- **With email set up:** _Forgot your password?_ on the sign-in page sends a
  reset link. It works once and expires in 2 hours.
- **For someone else:** on **Users**, press **Make reset link** (or **Send
  reset link** with email) next to their name, and give them the link.
- **For the owner, without email:** on the server, run

  ```bash
  sudo pagelet reset-password you@example.com
  ```

  It prints a link to choose a new password.

After 5 wrong passwords in 15 minutes, an account is locked for 15 minutes.
Waiting is enough; nothing needs resetting.

## Email

Email is optional. Without it, PageLet gives you links to copy instead of
sending them. To send invites and reset links automatically, fill in
**Settings → Email** with your email provider's SMTP details:

| Field                 | Usually                                                         |
| --------------------- | --------------------------------------------------------------- |
| Mail server           | Given by your provider, like `smtp.example.com`                 |
| Port and security     | 587 with STARTTLS, or 465 with TLS                              |
| Username and password | Many providers want an "app password" here, not your normal one |
| Send from             | An address your provider allows you to send from                |

Press **Send a test email** to check it works. The password is stored
encrypted.
