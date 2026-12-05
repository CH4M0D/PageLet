/**
 * The URL allow-list for links and images in page content.
 *
 * Allowed: http:, https:, mailto: (links only) and relative URLs such as
 * /guides/intro, #section or ../other. Everything else, including
 * javascript:, data: and vbscript:, is refused, because those can run code
 * or smuggle content into the page.
 */

// Control characters and whitespace inside a URL are a classic way to hide
// "java\tscript:" from naive checks; browsers ignore them, so we refuse them.
// eslint-disable-next-line no-control-regex
const SUSPICIOUS = /[\u0000-\u001f\u007f\s\\]/;

export function safeUrl(raw: string, kind: 'link' | 'image'): string | undefined {
  const url = raw.trim();
  if (url === '' || url.length > 2048 || SUSPICIOUS.test(url)) return undefined;

  // Relative URLs: no scheme at all. "//host" is protocol-relative, i.e. external
  // without a scheme check, so it is not treated as relative.
  if (url.startsWith('/') && !url.startsWith('//')) return url;
  if (kind === 'link' && url.startsWith('#')) return url;
  if (url.startsWith('./') || url.startsWith('../')) return url;

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  const allowed = kind === 'link' ? ['http:', 'https:', 'mailto:'] : ['http:', 'https:'];
  return allowed.includes(parsed.protocol) ? url : undefined;
}

export function isExternal(url: string): boolean {
  return /^https?:\/\//i.test(url);
}
