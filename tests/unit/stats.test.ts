/**
 * The building blocks of visitor statistics: telling readers from bots,
 * naming devices and sources, days in the site's time zone, and the charts.
 */
import { describe, expect, it } from 'vitest';
import { columnChart, levelOf, niceTicks, worldMap } from '../../src/modules/stats/charts.js';
import { addDays, addMonths, dayOf, daysBetween, hourOf } from '../../src/modules/stats/days.js';
import { createCountryLookup } from '../../src/modules/stats/geoip.js';
import {
  browserOf,
  cleanPath,
  cleanSearch,
  deviceOf,
  isCountable,
  sourceOf,
  systemOf,
  type Hit,
} from '../../src/modules/stats/visitor.js';

const CHROME_WIN =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const EDGE =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';
const SAFARI_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const CHROME_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1';
const ANDROID_PHONE =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const ANDROID_TABLET =
  'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Safari/537.36';
const IPAD =
  'Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

const hit = (fields: Partial<Hit> = {}): Hit => ({
  ip: '203.0.113.1',
  userAgent: CHROME_WIN,
  acceptLanguage: 'en',
  referer: '',
  host: 'docs.example.com',
  path: '/',
  query: new URLSearchParams(),
  optedOut: false,
  prefetch: false,
  ...fields,
});

describe('who is counted', () => {
  it('counts browsers', () => {
    for (const userAgent of [CHROME_WIN, EDGE, SAFARI_MAC, CHROME_IPHONE, ANDROID_PHONE, IPAD]) {
      expect(isCountable(hit({ userAgent }))).toBe(true);
    }
  });

  it('skips bots, scripts, previews and headless browsers', () => {
    for (const userAgent of [
      'Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)',
      'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)',
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36',
      'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
      'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)',
      'python-requests/2.32.3',
      'curl/8.5.0',
      '',
    ]) {
      expect(isCountable(hit({ userAgent }))).toBe(false);
    }
  });

  it('respects Do Not Track, prefetches and requests without languages', () => {
    expect(isCountable(hit({ optedOut: true }))).toBe(false);
    expect(isCountable(hit({ prefetch: true }))).toBe(false);
    expect(isCountable(hit({ acceptLanguage: '' }))).toBe(false);
  });
});

describe('device, browser and system', () => {
  it.each([
    [CHROME_WIN, 'desktop', 'Chrome', 'Windows'],
    [EDGE, 'desktop', 'Edge', 'Windows'],
    [SAFARI_MAC, 'desktop', 'Safari', 'macOS'],
    [CHROME_IPHONE, 'mobile', 'Chrome', 'iOS'],
    [ANDROID_PHONE, 'mobile', 'Chrome', 'Android'],
    [ANDROID_TABLET, 'tablet', 'Samsung Internet', 'Android'],
    [IPAD, 'tablet', 'Safari', 'iOS'],
    [
      'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
      'desktop',
      'Firefox',
      'Linux',
    ],
  ])('%#: %s', (ua, device, browser, system) => {
    expect(deviceOf(ua)).toBe(device);
    expect(browserOf(ua)).toBe(browser);
    expect(systemOf(ua)).toBe(system);
  });
});

describe('sources', () => {
  const from = (referer: string, query = '') =>
    sourceOf({ referer, host: 'docs.example.com:443', query: new URLSearchParams(query) });

  it('names well-known sites, and other sites by their domain', () => {
    expect(from('https://www.google.co.uk/')).toBe('Google');
    expect(from('https://duckduckgo.com/')).toBe('DuckDuckGo');
    expect(from('https://t.co/abc')).toBe('X (Twitter)');
    expect(from('https://www.example.org/blog/post')).toBe('example.org');
  });

  it('prefers a campaign tag, cleaned', () => {
    expect(from('https://www.google.com/', 'utm_source=Newsletter')).toBe('newsletter');
    expect(from('', 'ref=<script>alert(1)</script>')).toBe('scriptalert1script');
  });

  it("treats this site's own links, apps and typed addresses as direct", () => {
    expect(from('https://docs.example.com/guides')).toBe('');
    expect(from('')).toBe('');
    expect(from('android-app://com.slack/')).toBe('');
    expect(from('not a url')).toBe('');
  });
});

describe('paths and searches', () => {
  it('stores paths decoded, without trailing slashes or control characters', () => {
    expect(cleanPath('/guides/')).toBe('/guides');
    expect(cleanPath('/')).toBe('/');
    expect(cleanPath('/caf%C3%A9')).toBe('/café');
    expect(cleanPath('/bad%E0%A4%A')).toBe('/bad%E0%A4%A');
    expect(cleanPath('/a%0Ab')).toBe('/ab');
    expect(cleanPath(`/${'x'.repeat(500)}`)).toHaveLength(200);
  });

  it('counts searches lowercased with single spaces', () => {
    expect(cleanSearch('  Install   DOCKER ')).toBe('install docker');
  });
});

describe('days', () => {
  it("uses the site's time zone", () => {
    const ms = Date.UTC(2026, 0, 15, 23, 30);
    expect(dayOf(ms, 'UTC')).toBe('2026-01-15');
    expect(dayOf(ms, 'Asia/Colombo')).toBe('2026-01-16');
    expect(dayOf(ms, 'America/New_York')).toBe('2026-01-15');
    expect(hourOf(ms, 'Asia/Colombo')).toBe('05');
  });

  it('adds days and months across month, year and leap-day boundaries', () => {
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addMonths('2026-01-31', -11)).toBe('2025-02-01');
    expect(daysBetween('2026-03-30', '2026-04-02')).toEqual([
      '2026-03-30',
      '2026-03-31',
      '2026-04-01',
      '2026-04-02',
    ]);
  });
});

describe('charts', () => {
  it('uses round tick values', () => {
    expect(niceTicks(0)).toEqual([0, 1]);
    expect(niceTicks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(niceTicks(130)).toEqual([0, 50, 100, 150]);
    expect(niceTicks(1000)).toEqual([0, 500, 1000]);
  });

  it('shades countries on a log scale, busiest darkest', () => {
    expect(levelOf(0, 100)).toBe(0);
    expect(levelOf(1, 1)).toBe(5);
    expect(levelOf(100, 100)).toBe(5);
    expect(levelOf(1, 10_000)).toBe(1);
    expect(levelOf(100, 10_000)).toBeLessThan(levelOf(1000, 10_000));
  });

  it('escapes every label it draws', () => {
    const svg = columnChart(
      [{ value: 3, axisLabel: '<b>', tipValue: '3 "visitors"', tipLabel: "Mon & Tue's" }],
      { label: 'Chart <x>', format: String },
    );
    expect(svg).not.toMatch(/<b>|"visitors"|& /);
    expect(svg).toContain('&lt;b&gt;');
    expect(svg).toContain('Mon &amp; Tue&#39;s');
  });

  it('draws nothing for an empty column, but keeps it focusable', () => {
    const svg = columnChart(
      [
        { value: 0, axisLabel: 'a', tipValue: '0', tipLabel: 'A' },
        { value: 5, axisLabel: 'b', tipValue: '5', tipLabel: 'B' },
      ],
      { label: 'x', format: String },
    );
    expect(svg.match(/class="chart__bar"/g)).toHaveLength(1);
    expect(svg.match(/class="chart__col" tabindex="0"/g)).toHaveLength(2);
  });

  it('makes only countries with visitors focusable', () => {
    const svg = worldMap(new Map([['FR', 3]]), {
      label: 'map',
      nameOf: (code) => (code === 'FR' ? 'France' : code),
      tipValue: (n) => `${String(n)} visitors`,
    });
    expect(svg.match(/tabindex="0"/g)).toHaveLength(1);
    expect(svg).toContain('aria-label="France: 3 visitors"');
  });
});

describe('country lookup', () => {
  it('answers unknown, and warns once, without a database', () => {
    const warnings: string[] = [];
    const lookup = createCountryLookup('/no/such/file.mmdb', (message) => warnings.push(message));
    expect(lookup('8.8.8.8')).toBeUndefined();
    expect(lookup('not an ip')).toBeUndefined();
    expect(lookup('1.1.1.1')).toBeUndefined();
    expect(warnings).toHaveLength(1);
  });
});
