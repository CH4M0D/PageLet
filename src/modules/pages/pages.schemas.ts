/**
 * Validation for page forms and the page-tree API.
 */
import { z } from 'zod';
import { MEDIA_SRC } from '../../content/media-refs.js';
import { SLUG_MAX, SLUG_PATTERN } from '../../shared/slug.js';

const title = z.string().trim().min(1, 'validation.required').max(150, 'validation.tooLong');

/** Form fields arrive as strings; an empty parent means top level. */
const optionalId = z
  .union([z.literal(''), z.coerce.number().int().positive()])
  .optional()
  .transform((value) => (value === '' || value === undefined ? null : value));

export const newPageForm = z.object({ title, parentId: optionalId });

/** The fields sent along with imported Markdown files. */
export const importForm = z.object({ parentId: optionalId });

/** "Schedule": when the page goes live, in milliseconds since 1970 (UTC). */
export const scheduleBody = z.object({ at: z.number().int().positive() });

export const pageMetaForm = z.object({
  title,
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(1, 'validation.required')
    .max(SLUG_MAX, 'validation.tooLong')
    .regex(SLUG_PATTERN, { error: 'validation.invalidSlug' }),
  description: z.string().trim().max(300, 'validation.tooLong').default(''),
});

export type PageMetaInput = z.infer<typeof pageMetaForm>;

/** The page settings screen: details plus tags ("linux, basics"). */
export const pageSettingsForm = pageMetaForm.extend({
  tags: z.string().max(600, 'validation.tooLong').default(''),
});

/**
 * What the editor autosaves. The title may be empty while someone is typing
 * (publishing checks it); the content is cleaned by parseDocument.
 */
export const draftBody = z.object({
  title: z.string().trim().max(150, 'validation.tooLong'),
  description: z.string().trim().max(300, 'validation.tooLong').default(''),
  // Required: a save without content must never blank the page.
  doc: z.record(z.string(), z.unknown()),
  /**
   * The feature image, as its address (/media/<file>); null removes it.
   * Left out, the current one is kept.
   */
  image: z.string().regex(MEDIA_SRC).nullable().optional(),
  baseVersion: z.number().int().nonnegative().optional(),
});

export type DraftInput = z.infer<typeof draftBody>;

export const NUDGES = ['up', 'down', 'indent', 'outdent'] as const;
export type Nudge = (typeof NUDGES)[number];

export const nudgeForm = z.object({ direction: z.enum(NUDGES) });

export const moveBody = z.object({
  id: z.number().int().positive(),
  parentId: z.number().int().positive().nullable(),
  position: z.number().int().min(0).max(100_000),
});

export type MoveInput = z.infer<typeof moveBody>;
