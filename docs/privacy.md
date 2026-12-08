# Visitor statistics and privacy

docsite counts who reads your site so you can see what's useful and what's
missing. It does this on your own server, without cookies, and without
storing anyone's IP address. This page explains exactly what is counted, so
you can describe it to your readers.

This is not legal advice. You run the site, so you decide what your privacy
notice says. If you're unsure, ask someone who knows the rules where you and
your readers live.

## What is counted

For each day, docsite keeps **counts**:

- page views, per page address (without anything after a `?`)
- visitors (each counted once that day)
- for each visitor's first page that day: which page it was, where they came
  from (the other site's name, such as "Google", or a `utm_source` tag in the
  link), their country, their device type (desktop, mobile or tablet), their
  browser and their operating system
- the words people searched for on your site, and the searches that found
  nothing
- addresses that don't exist, and which page of your site linked to them

That is all that is stored: a table of days and numbers. There is no record
of any one visitor's visits.

## How visitors are counted without cookies

To count a visitor only once a day, docsite makes a code from:

- a random key that changes every day,
- the visitor's IP address, and
- their browser's user agent (for example "Firefox on Windows").

The code can't be turned back into the address. Only the codes for the
current day are kept, and they are deleted, together with that day's key,
when the day ends. After that, nobody (you included) can tell whether two
visits on different days came from the same person.

The country is looked up on your server, in a database that comes with
docsite ([DB-IP](https://db-ip.com), CC BY 4.0). Nothing about your readers
is sent to another company.

## Who is not counted

- People signed in to your site (you and your team).
- Search engine crawlers, link previews, monitoring tools and other bots.
- Readers whose browser sends **Do Not Track** or **Global Privacy Control**.
- Pages a browser loads ahead of time in case they're opened (prefetching).

## Do I need a cookie banner?

Cookie banners are needed when a site stores or reads something on the
reader's device that isn't strictly needed (EU ePrivacy rules), or tracks
people across sites or over time. docsite's statistics do neither: readers
get no cookies, and nothing is kept on their device. Signed-in team members
get one cookie that keeps them signed in, which is strictly necessary.

Counting still briefly uses the IP address to make the daily code, and that
is processing personal data under the GDPR. The usual basis is **legitimate
interest** (understanding how your site is used, in the least intrusive way
available). Mention it in your privacy notice; a template is below.

## Turning statistics off

**Settings → Visitor statistics → Count visitors.** Turning it off stops
counting and deletes everything counted so far. Statistics older than about
two years are deleted automatically.

## A privacy notice you can adapt

> **Visitor statistics**
>
> This site counts visits to understand which pages are useful. Counting
> happens on our own server; no cookies are used and nothing is shared with
> other companies. To count each visitor once a day, we briefly combine your
> IP address and browser type with a random key that changes daily, and keep
> only the resulting code until the end of that day. We don't store IP
> addresses. We keep only daily totals: pages viewed, the site that linked
> here, country, device type, browser, operating system and searches made on
> this site. If your browser sends "Do Not Track" or "Global Privacy
> Control", you are not counted. Our legal basis is our legitimate interest
> in understanding how the site is used. Contact: _your email address_.
