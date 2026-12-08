/**
 * The export format: a .zip anyone can open and read, and that another
 * PageLet can import.
 *
 *   site.json                    settings, spaces, the page tree, images, redirects
 *   README.txt                   what the files are
 *   pages/<space>/<page>.md      each page as Markdown, in folders like the page tree
 *   pages/<space>/<page>/…       its child pages
 *   pages/…/<page>.draft.md      unpublished changes to a live page, if any
 *   media/<file>                 images, under the names pages use (/media/<file>)
 *   brand/<file>                 logo and favicon
 *
 * Accounts, passwords, email settings and page history are not included: a
 * backup is the way to move a site exactly as it is.
 */
import { z } from 'zod';
import { SLUG_MAX, SLUG_PATTERN } from '../../shared/slug.js';
import {
  accentColor,
  customCss,
  defaultTheme,
  fontPairing,
  footerLinks,
  footerText,
  homeLayout,
  showSiteName,
} from '../appearance/appearance.settings.js';
import { BRAND_FILENAME } from '../appearance/brand-images.js';
import { maxUploadMb } from '../media/media.settings.js';
import { MEDIA_FILENAME } from '../media/media.storage.js';
import { hideFromSearchEngines, showPoweredBy } from '../settings/seo.settings.js';
import type { SettingDef } from '../settings/settings.service.js';
import {
  siteDescription,
  siteLanguage,
  siteName,
  siteTimeZone,
} from '../settings/site.settings.js';
import { TAG_NAME_MAX, TAGS_PER_PAGE } from '../tags/tags.service.js';

export const SITE_FILE = 'site.json';
export const README_FILE = 'README.txt';
export const FORMAT = 1;

/** Settings that move with a site, stored as they are. */
export const SITE_SETTINGS = [
  siteName,
  siteDescription,
  siteLanguage,
  siteTimeZone,
  hideFromSearchEngines,
  showPoweredBy,
  maxUploadMb,
] as SettingDef<unknown>[];

/**
 * Appearance settings, imported through the appearance service (which checks
 * footer links and refreshes the site's stylesheets). Logo and favicon travel
 * as files in brand/.
 */
export const LOOK_SETTINGS = {
  accent: accentColor,
  theme: defaultTheme,
  fonts: fontPairing,
  home: homeLayout,
  showName: showSiteName,
  footerText,
  footerLinks,
  customCss,
} as const;

export const PORTABLE_SETTINGS: readonly SettingDef<unknown>[] = [
  ...SITE_SETTINGS,
  ...(Object.values(LOOK_SETTINGS) as SettingDef<unknown>[]),
];

/** How deep pages may nest in site.json (far more than anyone uses). */
export const MAX_DEPTH = 30;

const slug = z.string().max(SLUG_MAX).regex(SLUG_PATTERN);
const time = z.iso.datetime({ offset: true }).transform((value) => Date.parse(value));
const pageFile = z
  .string()
  .max(1000)
  .regex(/^pages\/[^\\]+\.md$/)
  .refine((name) => !name.split('/').some((part) => part === '' || part === '.' || part === '..'));

export interface PageEntry {
  file: string;
  draftFile?: string | undefined;
  slug: string;
  status: 'draft' | 'published' | 'scheduled';
  /** When a scheduled page goes live. */
  publishAt?: number | undefined;
  publishedAt?: number | undefined;
  createdAt?: number | undefined;
  tags: string[];
  children: PageEntry[];
}

/** What site.json says about one page, as written (times as ISO strings). */
interface PageEntryJson {
  file: string;
  draftFile?: string | undefined;
  slug: string;
  status: 'draft' | 'published' | 'scheduled';
  publishAt?: string | undefined;
  publishedAt?: string | undefined;
  createdAt?: string | undefined;
  tags?: string[] | undefined;
  children?: PageEntryJson[] | undefined;
}

const pageEntry: z.ZodType<PageEntry, PageEntryJson> = z.lazy(() =>
  z.object({
    file: pageFile,
    draftFile: pageFile.optional(),
    slug,
    status: z.enum(['draft', 'published', 'scheduled']),
    publishAt: time.optional(),
    publishedAt: time.optional(),
    createdAt: time.optional(),
    tags: z.array(z.string().max(TAG_NAME_MAX)).max(TAGS_PER_PAGE).default([]),
    children: z.array(pageEntry).max(10_000).default([]),
  }),
);

export const siteFileSchema = z.object({
  format: z.literal(FORMAT),
  // docsite: exported before the project was renamed to PageLet.
  app: z.enum(['pagelet', 'docsite']),
  version: z.string().max(50),
  exportedAt: z.string().max(50),
  settings: z.record(z.string().max(100), z.unknown()).default({}),
  brand: z
    .object({
      logo: z
        .string()
        .regex(/^brand\/[^/]+$/)
        .refine((name) => BRAND_FILENAME.test(name.slice(6)))
        .nullable()
        .default(null),
      favicon: z
        .string()
        .regex(/^brand\/[^/]+$/)
        .refine((name) => BRAND_FILENAME.test(name.slice(6)))
        .nullable()
        .default(null),
    })
    .default({ logo: null, favicon: null }),
  spaces: z
    .array(
      z.object({
        slug,
        title: z.string().trim().min(1).max(80),
        description: z.string().max(200).default(''),
        icon: z.string().max(8).nullable().default(null),
        visibility: z.enum(['public', 'private']),
        pages: z.array(pageEntry).max(10_000).default([]),
      }),
    )
    .max(1000),
  media: z
    .array(
      z.object({
        file: z
          .string()
          .regex(/^media\/[^/]+$/)
          .refine((name) => MEDIA_FILENAME.test(name.slice(6))),
        originalName: z.string().max(500).default('image'),
        alt: z.string().max(2000).default(''),
        createdAt: time.optional(),
      }),
    )
    .max(100_000)
    .default([]),
  redirects: z
    .array(
      z.object({
        from: z
          .string()
          .max(1000)
          .regex(/^\/[^\s]*$/),
        page: pageFile,
      }),
    )
    .max(100_000)
    .default([]),
});

export type SiteFile = z.infer<typeof siteFileSchema>;
export type SiteFileJson = z.input<typeof siteFileSchema>;

/** Every page in the tree, parents before their children. */
export function walkPages(
  entries: readonly PageEntry[],
  visit: (entry: PageEntry, parent: PageEntry | null, depth: number) => void,
  parent: PageEntry | null = null,
  depth = 1,
): void {
  for (const entry of entries) {
    visit(entry, parent, depth);
    walkPages(entry.children, visit, entry, depth + 1);
  }
}

export const README = `This is an export of a PageLet site.

site.json   The site's settings, its spaces, the order of the pages, tags,
            image descriptions and redirects.
pages/      Every page as a Markdown file, in a folder per space. Child pages
            are in a folder named after their parent. A page with changes that
            weren't published yet also has a .draft.md file with those changes.
media/      The images, under the names the pages use (/media/<name>).
brand/      The logo and favicon.

To move this site to another PageLet site, set up the new site with "Start
empty", then go to Import and export in the admin and import this file.

Not included: accounts and passwords, email settings and page history.
To move a site exactly as it is, use a backup instead.
`;
