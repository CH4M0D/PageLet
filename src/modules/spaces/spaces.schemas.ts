/**
 * Validation for the space form.
 */
import { z } from 'zod';
import { SLUG_MAX, SLUG_PATTERN } from '../../shared/slug.js';

/**
 * Space slugs are the first part of public URLs, so they must not collide
 * with the site's own top-level routes.
 */
export const RESERVED_SPACE_SLUGS: ReadonlySet<string> = new Set([
  'admin',
  'setup',
  'api',
  'assets',
  'media',
  'tags',
  'search',
  'healthz',
  'feed.xml',
  'sitemap.xml',
  'robots.txt',
  'favicon.ico',
  'theme.css',
]);

export const spaceForm = z.object({
  title: z.string().trim().min(1, 'validation.required').max(80, 'validation.tooLong'),
  // Empty means "make one from the title".
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .max(SLUG_MAX, 'validation.tooLong')
    .refine((slug) => slug === '' || SLUG_PATTERN.test(slug), { error: 'validation.invalidSlug' }),
  description: z.string().trim().max(200, 'validation.tooLong').default(''),
  icon: z.string().trim().max(8, 'validation.tooLong').default(''),
  visibility: z.enum(['public', 'private'], { error: 'validation.invalidChoice' }),
});

export type SpaceInput = z.infer<typeof spaceForm>;

export const idParam = z.object({ id: z.coerce.number().int().positive() });

export const reorderBody = z.object({ ids: z.array(z.number().int().positive()).max(1000) });
