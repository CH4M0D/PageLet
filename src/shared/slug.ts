/**
 * URL slugs: the readable parts of addresses like /guides/getting-started.
 *
 * Slugs are lowercase ASCII letters, digits and single hyphens, so they look
 * the same everywhere and never need escaping. Accented letters lose their
 * accents ("Café" → "cafe"); other scripts are dropped, and a title with no
 * usable characters falls back to "page".
 */
export const SLUG_MAX = 80;
export const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function slugify(text: string, fallback = 'page'): string {
  const slug = text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX)
    .replace(/-+$/, '');
  return slug || fallback;
}

export function isValidSlug(slug: string): boolean {
  return slug.length <= SLUG_MAX && SLUG_PATTERN.test(slug);
}

/**
 * Returns `base`, or `base-2`, `base-3`… — the first one `isTaken` says is free.
 * Keeps the result within SLUG_MAX by trimming the base, not the number.
 */
export function uniqueSlug(base: string, isTaken: (slug: string) => boolean): string {
  if (!isTaken(base)) return base;
  for (let n = 2; ; n++) {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, SLUG_MAX - suffix.length).replace(/-+$/, '')}${suffix}`;
    if (!isTaken(candidate)) return candidate;
  }
}
