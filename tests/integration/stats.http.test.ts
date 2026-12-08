/**
 * Visitor statistics over HTTP: who is counted (readers, once a day) and who
 * isn't (the team, bots, Do Not Track), what is stored (counts only), the
 * Statistics screen and its live numbers, and the switch that deletes it all.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DAY, MINUTE } from '../../src/shared/time.js';
import { createTestApp, type TestApp } from '../helpers/app.js';
import { TestClient } from '../helpers/client.js';
import { createContent } from '../helpers/content.js';

const PASSWORD = 'x'.repeat(12);
const FIREFOX = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0';
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

let t: TestApp;
let owner: TestClient;

beforeEach(async () => {
  t = await createTestApp();
  const c = await createContent({ db: t.db, clock: t.clock });
  const guides = c.space('Guides');
  c.page(guides.id, 'Intro', { text: 'Getting started with the basics.' });
  c.page(guides.id, 'Install', { text: 'How to install it.' });
  owner = new TestClient(t.app);
  await owner.login('owner@example.com', PASSWORD);
});
afterEach(async () => {
  await t.app.close();
});

/** A reader's browser: a real user agent and languages, from an address. */
const read = (
  url: string,
  options: { ip?: string; ua?: string; headers?: Record<string, string> } = {},
) =>
  t.app.inject({
    method: 'GET',
    url,
    remoteAddress: options.ip ?? '203.0.113.1',
    headers: {
      accept: 'text/html',
      'accept-language': 'en-GB,en;q=0.9',
      'user-agent': options.ua ?? FIREFOX,
      ...options.headers,
    },
  });

const counts = (kind: string) =>
  Object.fromEntries(
    t.db
      .prepare<[string], { key: string; count: number }>(
        'SELECT key, SUM(count) AS count FROM stats_daily WHERE kind = ? GROUP BY key',
      )
      .all(kind)
      .map((row) => [row.key, row.count]),
  );

describe('counting', () => {
  it('counts page views, and each visitor once a day with their country, device and source', async () => {
    expect(
      (await read('/guides/intro', { headers: { referer: 'https://www.google.com/' } })).statusCode,
    ).toBe(200);
    await read('/guides/install');
    await read('/guides/intro');
    await read('/guides/intro', { ip: '198.51.100.1', ua: IPHONE });

    expect(counts('views')).toEqual({ '': 4 });
    expect(counts('visitors')).toEqual({ '': 2 });
    expect(counts('page')).toEqual({ '/guides/intro': 3, '/guides/install': 1 });
    expect(counts('entry')).toEqual({ '/guides/intro': 2 });
    expect(counts('source')).toEqual({ Google: 1, '': 1 });
    expect(counts('country')).toEqual({ DE: 1, JP: 1 });
    expect(counts('device')).toEqual({ desktop: 1, mobile: 1 });
    expect(counts('browser')).toEqual({ Firefox: 1, Safari: 1 });
    expect(counts('os')).toEqual({ Windows: 1, iOS: 1 });

    // A new day: the same reader is a new visitor (yesterday can't be linked).
    t.clock.advance(DAY);
    await read('/guides/intro');
    expect(counts('visitors')).toEqual({ '': 3 });
  });

  it('stores no IP address, user agent or anything else per visitor', async () => {
    await read('/guides/intro');
    const dump = JSON.stringify([
      t.db.prepare('SELECT * FROM stats_daily').all(),
      t.db.prepare('SELECT * FROM stats_visitors').all(),
      t.db.prepare("SELECT * FROM settings WHERE key LIKE 'stats.%'").all(),
    ]);
    expect(dump).not.toContain('203.0.113.1');
    expect(dump).not.toContain('Firefox/133');
    const hashes = t.db.prepare<[], { hash: string }>('SELECT hash FROM stats_visitors').all();
    expect(hashes).toHaveLength(1);
    expect(hashes[0]?.hash).toMatch(/^[0-9a-f]{32}$/);
  });

  it('forgets yesterday: the daily key changes and old visitor hashes are deleted', async () => {
    await read('/guides/intro');
    const key = () =>
      t.db
        .prepare<[], { value: string }>("SELECT value FROM settings WHERE key = 'stats.dailyKey'")
        .get()?.value;
    const before = key();
    t.clock.advance(DAY);
    await t.app.backgroundJobs.find((job) => job.name === 'stats')?.run();
    expect(key()).not.toBe(before);
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM stats_visitors').get()).toEqual({ n: 0 });
    // The counts stay.
    expect(counts('views')).toEqual({ '': 1 });
  });

  it("doesn't count the team, bots, scripts, prefetches or readers who opt out", async () => {
    await owner.get('/guides/intro', { 'user-agent': FIREFOX, 'accept-language': 'en' });
    await read('/guides/intro', {
      ua: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
    });
    await read('/guides/intro', { ua: 'curl/8.5.0' });
    await read('/guides/intro', { headers: { 'accept-language': '' } });
    await read('/guides/intro', { headers: { dnt: '1' } });
    await read('/guides/intro', { headers: { 'sec-gpc': '1' } });
    await read('/guides/intro', { headers: { 'sec-purpose': 'prefetch' } });
    // Not pages: admin screens, assets, feeds, health checks.
    await read('/healthz');
    await read('/feed.xml');
    await read('/admin/login');
    expect(counts('views')).toEqual({});
  });

  it('counts the home page, spaces, the search page and tags, but not redirects', async () => {
    await read('/');
    await read('/guides');
    await read('/search?q=install');
    await read('/guides/');
    expect(counts('page')).toEqual({ '/': 1, '/guides': 1, '/search': 1 });
  });

  it('counts broken links with the page that linked to them', async () => {
    await read('/guides/missing', { headers: { referer: 'http://localhost:80/guides/intro' } });
    await read('/nowhere');
    await read('/assets/gone.css');
    await read('/media/gone.png');
    expect(counts('missing')).toEqual({ '/guides/missing': 1, '/nowhere': 1 });
    expect(counts('missing-from')).toEqual({ '/guides/missing\n/guides/intro': 1 });
    // A broken link is not a page view.
    expect(counts('views')).toEqual({});
  });

  it('ignores what browsers fetch by themselves, and admin pages as the source', async () => {
    const login = { referer: 'http://localhost:80/admin/login' };
    // The tab icon, asked for by the browser while the sign-in page is open.
    await read('/favicon.ico', {
      headers: { ...login, accept: 'image/avif,image/webp,*/*', 'sec-fetch-dest': 'image' },
    });
    await read('/favicon.ico', { headers: login });
    await read('/apple-touch-icon-precomposed.png');
    // An image or script that is missing is not a broken page link.
    await read('/guides/diagram.png', { headers: { 'sec-fetch-dest': 'image' } });
    await read('/guides/old.js', { headers: { accept: '*/*' } });
    // A real missing page opened from the admin counts, without the admin as its source.
    await read('/guides/gone', { headers: { ...login, 'sec-fetch-dest': 'document' } });
    expect(counts('missing')).toEqual({ '/guides/gone': 1 });
    expect(counts('missing-from')).toEqual({});
  });

  it('counts the words a reader stops at, not every keystroke', async () => {
    for (const q of ['i', 'in', 'ins', 'inst', 'install']) await read(`/api/search?q=${q}`);
    await read('/search?q=install');
    t.clock.advance(MINUTE);
    await read('/api/search?q=kubernetes');
    t.clock.advance(MINUTE);
    await t.app.backgroundJobs.find((job) => job.name === 'stats')?.run();
    expect(counts('search')).toEqual({ install: 1, kubernetes: 1 });
    expect(counts('search-none')).toEqual({ kubernetes: 1 });
  });

  it('limits how many different keys junk requests can add in a day', async () => {
    t.db.exec(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 1000)
       INSERT INTO stats_daily (day, kind, key, count)
       SELECT '2026-01-15', 'missing', '/junk-' || i, 1 FROM n`,
    );
    await read('/one-more');
    await read('/junk-1');
    expect(counts('missing')['(other)']).toBe(1);
    expect(counts('missing')['/junk-1']).toBe(2);
    expect(counts('missing')['/one-more']).toBeUndefined();
  });
});

describe('Statistics screen', () => {
  it('shows totals, the chart, the map and the lists', async () => {
    await read('/guides/intro', { headers: { referer: 'https://news.ycombinator.com/item?id=1' } });
    await read('/guides/install', { ip: '198.51.100.1', ua: IPHONE });
    await read('/guides/nope');

    const page = await owner.get('/admin/stats?range=7d');
    expect(page.statusCode).toBe(200);
    const html = page.body;
    expect(html).toContain('aria-current="page">Last 7 days');
    const tile = (label: string, value: string) =>
      new RegExp(`>${label}</h2>\\s*<p class="board-tile__value">${value}<`);
    expect(html).toMatch(tile('Visitors', '2'));
    expect(html).toMatch(tile('Page views', '2'));
    expect(html).toContain('Entry pages');
    expect(html).toContain('<svg class="chart"');
    expect(html).toContain('<svg class="map"');
    // Countries shaded, named in the tooltip and the list.
    expect(html).toMatch(/class="map__land map__land--5"[^>]*aria-label="Germany: 1 visitor"/);
    expect(html).toMatch(/>\s*Japan\s*</);
    // Pages by their title, sources by name, broken links by path.
    expect(html).toContain('<a href="/guides/intro">Intro</a>');
    expect(html).toContain('Hacker News');
    expect(html).toContain('/guides/nope');
    expect(html).toContain('IP geolocation by');
  });

  it('has a chart for each range, with an hourly one for today', async () => {
    await read('/guides/intro');
    for (const range of ['today', '7d', '30d', '12m']) {
      const page = await owner.get(`/admin/stats?range=${range}`);
      expect(page.statusCode).toBe(200);
      expect(page.body).toContain('class="chart__col"');
    }
    expect((await owner.get('/admin/stats?range=today')).body).toContain('Visitors by hour');
    expect((await owner.get('/admin/stats?range=12m')).body).toContain('Visitors by month');
    // An unknown range falls back to 7 days.
    expect((await owner.get('/admin/stats?range=forever')).body).toContain(
      'aria-current="page">Last 7 days',
    );
  });

  it('compares today with yesterday up to the same hour', async () => {
    // Now is 12:00. Yesterday: one visitor at 09:00, two more at 15:00.
    t.clock.advance(-DAY - 3 * 60 * MINUTE);
    await read('/guides/intro');
    t.clock.advance(6 * 60 * MINUTE);
    await read('/guides/intro', { ip: '198.51.100.1' });
    await read('/guides/intro', { ip: '203.0.113.2' });
    t.clock.advance(DAY - 3 * 60 * MINUTE);
    await read('/guides/intro');
    await read('/guides/install', { ip: '198.51.100.1' });

    const html = (await owner.get('/admin/stats?range=today')).body;
    // 2 today against 1 by noon yesterday, not against all 3.
    expect(html).toContain('+100% vs yesterday at this time');
  });

  it('shows who is reading right now, updated by the live endpoint', async () => {
    await read('/guides/intro');
    await read('/guides/intro', { ip: '198.51.100.1' });
    const live = await owner.get('/admin/api/stats/live', { accept: 'application/json' });
    expect(live.statusCode).toBe(200);
    expect(live.json()).toMatchObject({
      visitorsText: '2 visitors',
      pages: [{ path: '/guides/intro', title: 'Intro', count: '2' }],
    });
    // Five minutes later they've gone.
    t.clock.advance(6 * MINUTE);
    expect(
      (await owner.get('/admin/api/stats/live', { accept: 'application/json' })).json(),
    ).toMatchObject({
      visitorsText: '0 visitors',
      pages: [],
    });
    // The dashboard has the same tile.
    expect((await owner.get('/admin')).body).toContain('data-stats-live="/admin/api/stats/live"');
  });

  it('puts everything on the dashboard as tiles, top five of each', async () => {
    for (let n = 1; n <= 7; n++) await read(`/missing-${String(n)}`);
    await read('/guides/intro', { ip: '198.51.100.1' });

    const html = (await owner.get('/admin')).body;
    expect(html).toContain('<svg class="chart"');
    expect(html).toContain('<svg class="map"');
    for (const title of [
      'Top pages',
      'Sources',
      'Top countries',
      'Devices',
      'Browsers',
      'Operating systems',
      'Site searches',
      'Searches with no results',
      'Broken links',
    ]) {
      expect(html).toContain(`>${title}</h2>`);
    }
    expect(html).not.toContain('Entry pages');
    // Seven broken links: five shown, and a link to all of them.
    const missing = html.slice(html.indexOf('id="missing"'));
    expect(missing.match(/meter-list__row/g)).toHaveLength(5);
    expect(missing).toContain('href="/admin/stats?range=7d#missing"');
    // The period can be changed right there.
    const today = (await owner.get('/admin?range=today')).body;
    expect(today).toContain('aria-current="page">Today');
    expect(today).toContain('Visitors by hour');
  });

  it('is for signed-in team members only', async () => {
    expect((await read('/admin/stats')).statusCode).toBe(303);
    expect(
      (await read('/admin/api/stats/live', { headers: { accept: 'application/json' } })).statusCode,
    ).toBe(401);
  });
});

describe('switching statistics off', () => {
  it('stops counting and deletes everything counted', async () => {
    await read('/guides/intro');
    await owner.get('/admin/settings');
    expect((await owner.post('/admin/settings/stats', {})).statusCode).toBe(303);

    expect(t.db.prepare('SELECT COUNT(*) AS n FROM stats_daily').get()).toEqual({ n: 0 });
    expect(t.db.prepare('SELECT COUNT(*) AS n FROM stats_visitors').get()).toEqual({ n: 0 });
    await read('/guides/intro');
    expect(counts('views')).toEqual({});

    const page = await owner.get('/admin/stats');
    expect(page.body).toContain('Visitor statistics are off');
    expect(page.body).not.toContain('<svg class="map"');
    expect((await owner.get('/admin')).body).not.toContain('data-stats-live');
    // The privacy note says what's true.
    expect((await owner.get('/admin/settings')).body).toContain('no tracking and no analytics');

    await owner.post('/admin/settings/stats', { enabled: 'on' });
    await read('/guides/intro');
    expect(counts('views')).toEqual({ '': 1 });
    expect((await owner.get('/admin/settings')).body).toContain(
      'counts visitors on its own server',
    );
  });
});
