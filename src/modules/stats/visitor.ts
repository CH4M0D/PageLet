/**
 * What a request says about its visitor, reduced to the few coarse labels
 * the statistics keep: device type, browser, operating system and where they
 * came from. Nothing here is stored as-is.
 */

/** The parts of a request the statistics look at. */
export interface Hit {
  ip: string;
  userAgent: string;
  acceptLanguage: string;
  /** The Referer header, if any. */
  referer: string;
  /** This site's host name, to tell other sites' links from our own. */
  host: string;
  /** The path, without the query string. */
  path: string;
  query: URLSearchParams;
  /** Do Not Track or Global Privacy Control. */
  optedOut: boolean;
  /** A browser prefetching the page, not a person opening it. */
  prefetch: boolean;
}

export const PATH_MAX = 200;

/** Crawlers, link previews, monitors, scripts and headless browsers. */
const BOT_PATTERN =
  /bot\b|bot\/|crawl|spider|slurp|archiv|scrap|fetch|monitor|uptime|preview|scan|check|curl|wget|python|java\/|go-http|httpclient|okhttp|axios|node-fetch|undici|headless|lighthouse|phantom|selenium|puppeteer|playwright|facebookexternalhit|embedly|whatsapp|telegram|discord|slack|skype|feed|rss|validator/i;

/**
 * Whether a request is a person reading the site, who hasn't asked not to be
 * counted. Real browsers always send a Mozilla-style user agent and the
 * languages they accept; most bots and scripts don't.
 */
export function isCountable(hit: Hit): boolean {
  if (hit.optedOut || hit.prefetch) return false;
  if (!hit.acceptLanguage || !hit.userAgent.startsWith('Mozilla/')) return false;
  return !BOT_PATTERN.test(hit.userAgent);
}

export type Device = 'desktop' | 'mobile' | 'tablet';

export function deviceOf(userAgent: string): Device {
  if (/iPad|Tablet|PlayBook|Silk/.test(userAgent)) return 'tablet';
  if (userAgent.includes('Android') && !userAgent.includes('Mobile')) return 'tablet';
  if (/Mobi|iPhone|iPod|Android|Opera Mini|IEMobile/.test(userAgent)) return 'mobile';
  return 'desktop';
}

// Order matters: Edge, Opera and Samsung Internet also say "Chrome", and
// every browser on iOS says "Safari".
const BROWSERS: readonly [RegExp, string][] = [
  [/Edg(e|A|iOS)?\//, 'Edge'],
  [/OPR\/|Opera/, 'Opera'],
  [/SamsungBrowser\//, 'Samsung Internet'],
  [/Vivaldi\//, 'Vivaldi'],
  [/YaBrowser\//, 'Yandex Browser'],
  [/Firefox\/|FxiOS\//, 'Firefox'],
  [/Chrome\/|CriOS\//, 'Chrome'],
  [/Version\/[\d.]+.*Safari\//, 'Safari'],
];

export function browserOf(userAgent: string): string {
  return BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1] ?? 'Other';
}

const SYSTEMS: readonly [RegExp, string][] = [
  [/Android/, 'Android'],
  [/iPhone|iPad|iPod/, 'iOS'],
  [/Windows/, 'Windows'],
  [/CrOS/, 'ChromeOS'],
  [/Mac OS X|Macintosh/, 'macOS'],
  [/Linux|X11/, 'Linux'],
];

export function systemOf(userAgent: string): string {
  return SYSTEMS.find(([pattern]) => pattern.test(userAgent))?.[1] ?? 'Other';
}

/** Well-known sites, under one name however many domains they use. */
const KNOWN_SOURCES: readonly [RegExp, string][] = [
  [/(^|\.)google\.[a-z.]+$/, 'Google'],
  [/(^|\.)bing\.com$/, 'Bing'],
  [/(^|\.)duckduckgo\.com$/, 'DuckDuckGo'],
  [/(^|\.)yahoo\.[a-z.]+$/, 'Yahoo'],
  [/(^|\.)yandex\.[a-z.]+$/, 'Yandex'],
  [/(^|\.)baidu\.com$/, 'Baidu'],
  [/(^|\.)ecosia\.org$/, 'Ecosia'],
  [/(^|\.)search\.brave\.com$/, 'Brave Search'],
  [/(^|\.)startpage\.com$/, 'Startpage'],
  [/(^|\.)qwant\.com$/, 'Qwant'],
  [/(^|\.)github\.com$/, 'GitHub'],
  [/(^|\.)reddit\.com$/, 'Reddit'],
  [/^news\.ycombinator\.com$/, 'Hacker News'],
  [/(^|\.)(twitter\.com|x\.com|t\.co)$/, 'X (Twitter)'],
  [/(^|\.)(facebook\.com|fb\.com)$/, 'Facebook'],
  [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'LinkedIn'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'],
  [/(^|\.)stackoverflow\.com$/, 'Stack Overflow'],
  [/(^|\.)chatgpt\.com$/, 'ChatGPT'],
];

const CAMPAIGN_PARAMS = ['utm_source', 'ref', 'source'];

/**
 * Where a visitor came from: a campaign tag in the link (?utm_source=…),
 * else the other site's name. '' means typed in, a bookmark, or an app that
 * sends no referrer. Links within this site aren't sources.
 */
export function sourceOf(hit: Pick<Hit, 'referer' | 'host' | 'query'>): string {
  for (const name of CAMPAIGN_PARAMS) {
    const tag = hit.query
      .get(name)
      ?.trim()
      .toLowerCase()
      .replace(/[^a-z0-9._ -]/g, '')
      .slice(0, 60);
    if (tag) return tag;
  }
  const host = hostOf(hit.referer);
  if (!host || host === hostnameOf(hit.host)) return '';
  return KNOWN_SOURCES.find(([pattern]) => pattern.test(host))?.[1] ?? host.replace(/^www\./, '');
}

/** The Host header without its port (\xample.com:8080\, \[::1]:80\). */
const hostnameOf = (host: string): string => host.toLowerCase().replace(/:\d+$/, '');

function hostOf(url: string): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    return ['http:', 'https:'].includes(parsed.protocol)
      ? parsed.hostname.toLowerCase()
      : undefined;
  } catch {
    return undefined;
  }
}

/** The path of a link from this same site, for "linked from" on broken links. */
/**
 * Addresses that are never pages people read: the admin, files, and what
 * browsers ask for by themselves (tab icons).
 */
const NOT_PAGES =
  /^\/(admin|api|assets|media|setup|healthz|theme\.css|custom\.css|favicon\.ico|apple-touch-icon[\w-]*\.png)(\/|$)/;

export function isPagePath(path: string): boolean {
  return !NOT_PAGES.test(path);
}

/** The page of this site a reader came from; not the admin or sign-in pages. */
export function internalReferrer(hit: Pick<Hit, 'referer' | 'host'>): string | undefined {
  try {
    const url = new URL(hit.referer);
    if (url.hostname.toLowerCase() !== hostnameOf(hit.host)) return undefined;
    const path = cleanPath(url.pathname);
    return isPagePath(path) ? path : undefined;
  } catch {
    return undefined;
  }
}

/** A path as stored: decoded where possible, no trailing slash, limited length. */
export function cleanPath(pathname: string): string {
  let path = pathname;
  try {
    path = decodeURI(pathname);
  } catch {
    // Keep it encoded: a malformed escape is still a path someone tried.
  }
  if (path.length > 1) path = path.replace(/\/+$/, '');
  // Control characters have no place in a report.
  // eslint-disable-next-line no-control-regex
  path = path.replace(/[\u0000-\u001f\u007f]/g, '');
  return (path || '/').slice(0, PATH_MAX);
}

/** Search words as counted: lowercased, single spaces, limited length. */
export function cleanSearch(query: string): string {
  return query.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 100);
}
