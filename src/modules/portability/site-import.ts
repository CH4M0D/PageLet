/**
 * Imports an export .zip (see site-archive.ts) into an empty site.
 *
 * Everything is checked before anything is written: site.json, every page's
 * Markdown, and that each file it names is there and not too large. Then the
 * images are stored (re-encoded like any upload, under the names the pages
 * use), and spaces, pages, tags, redirects and settings are created in one
 * transaction. If anything fails, the images stored so far are removed again
 * and the site is left as it was. The logo and favicon come last; if they
 * can't be used, the import still counts and the page says so.
 *
 * Pages go through the same services as the editor (create, save, publish,
 * schedule), so imported content is cleaned and rendered exactly like typed
 * content.
 */
import yauzl from 'yauzl';
import { fromMarkdown, type ImportedPage } from '../../content/markdown-import.js';
import type { DocNode } from '../../content/types.js';
import { parseVideoUrl } from '../../content/video.js';
import type { Db } from '../../db/connection.js';
import { AppError, badRequest } from '../../shared/errors.js';
import type { Clock } from '../../shared/time.js';
import type { Actor } from '../../shared/types.js';
import { assertCan } from '../auth/permissions.js';
import {
  checkFooterLinks,
  type AppearanceService,
  type Look,
} from '../appearance/appearance.service.js';
import { showSiteName } from '../appearance/appearance.settings.js';
import type { MediaService } from '../media/media.service.js';
import { UPLOAD_LIMIT_CEILING_MB } from '../media/media.settings.js';
import type { PagesService } from '../pages/pages.service.js';
import type { SettingDef, SettingsService } from '../settings/settings.service.js';
import { RESERVED_SPACE_SLUGS } from '../spaces/spaces.schemas.js';
import type { SpacesService } from '../spaces/spaces.service.js';
import type { TagsService } from '../tags/tags.service.js';
import type { PortabilityRepository } from './portability.repository.js';
import {
  FORMAT,
  LOOK_SETTINGS,
  MAX_DEPTH,
  SITE_FILE,
  SITE_SETTINGS,
  siteFileSchema,
  walkPages,
  type PageEntry,
  type SiteFile,
} from './site-archive.js';

/** Largest .zip that can be imported. */
export const IMPORT_MAX_BYTES = 2 * 1024 * 1024 * 1024;
const SITE_FILE_MAX = 20 * 1024 * 1024;
const MARKDOWN_MAX = 2 * 1024 * 1024;
const IMAGE_MAX = UPLOAD_LIMIT_CEILING_MB * 1024 * 1024;
const BRAND_MAX = 10 * 1024 * 1024;
const MAX_ENTRIES = 200_000;
const MAX_PAGES = 20_000;

export interface ImportSummary {
  spaces: number;
  pages: number;
  images: number;
  /** The logo or favicon couldn't be used; everything else was imported. */
  brandFailed: boolean;
}

export interface SiteImporter {
  /** True when there's nothing an import could collide with. */
  canImport(): boolean;
  importZip(actor: Actor, zipFile: string): Promise<ImportSummary>;
}

// --- Reading the zip --------------------------------------------------------

const notZip = (cause?: unknown) => badRequest('portability.errors.notZip', { cause });

function openZip(file: string): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(
      file,
      { lazyEntries: true, autoClose: false, decodeStrings: true, validateEntrySizes: true },
      (error, zip) => {
        if (error) reject(notZip(error));
        else resolve(zip);
      },
    );
  });
}

/** Every file in the zip by name (folders left out). */
function listEntries(zip: yauzl.ZipFile): Promise<Map<string, yauzl.Entry>> {
  if (zip.entryCount > MAX_ENTRIES) return Promise.reject(notZip());
  return new Promise((resolve, reject) => {
    const entries = new Map<string, yauzl.Entry>();
    zip.on('entry', (entry: yauzl.Entry) => {
      if (!entry.fileName.endsWith('/')) entries.set(entry.fileName, entry);
      zip.readEntry();
    });
    zip.on('end', () => {
      resolve(entries);
    });
    // Includes unsafe names such as "../x" or "/etc/x", which yauzl refuses.
    zip.on('error', (error: unknown) => {
      reject(notZip(error));
    });
    zip.readEntry();
  });
}

function readEntry(zip: yauzl.ZipFile, entry: yauzl.Entry): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error) {
        reject(notZip(error));
        return;
      }
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer) => chunks.push(chunk));
      stream.on('end', () => {
        resolve(Buffer.concat(chunks));
      });
      stream.on('error', (cause: unknown) => {
        reject(notZip(cause));
      });
    });
  });
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

// --- Checking site.json -----------------------------------------------------

function parseSiteFile(data: Buffer): SiteFile {
  let json: unknown;
  try {
    json = JSON.parse(utf8.decode(data));
  } catch (error) {
    throw badRequest('portability.errors.badSiteFile', {
      params: { reason: 'not JSON' },
      cause: error,
    });
  }
  const format = (json as { format?: unknown } | null)?.format;
  if (typeof format === 'number' && format > FORMAT) {
    throw badRequest('portability.errors.newerFormat');
  }
  let parsed: ReturnType<typeof siteFileSchema.safeParse>;
  try {
    parsed = siteFileSchema.safeParse(json);
  } catch (error) {
    // Absurdly deep nesting.
    throw badRequest('portability.errors.tooDeep', { cause: error });
  }
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue && issue.path.length > 0 ? issue.path.join('.') : 'site.json';
    throw badRequest('portability.errors.badSiteFile', {
      params: { reason: `${where}: ${issue?.message ?? 'invalid'}` },
    });
  }
  return parsed.data;
}

/** Imported settings that fit their rules; anything else keeps its current value. */
function readSettings(site: SiteFile, current: Look) {
  const valid = <T>(def: SettingDef<T>): { ok: true; value: T } | { ok: false } => {
    if (!(def.key in site.settings)) return { ok: false };
    const parsed = def.schema.safeParse(site.settings[def.key]);
    return parsed.success ? { ok: true, value: parsed.data } : { ok: false };
  };

  const plain: { def: SettingDef<unknown>; value: unknown }[] = [];
  for (const def of SITE_SETTINGS) {
    const result = valid(def);
    if (result.ok) plain.push({ def, value: result.value });
  }

  const look: Look = { ...current };
  for (const [field, def] of Object.entries(LOOK_SETTINGS) as [keyof Look, SettingDef<unknown>][]) {
    const result = valid(def);
    if (result.ok) (look as unknown as Record<string, unknown>)[field] = result.value;
  }
  try {
    checkFooterLinks(look.footerLinks);
  } catch {
    look.footerLinks = current.footerLinks;
  }
  return { plain, look };
}

/** Fills in video thumbnails from the imported images (Markdown doesn't keep them). */
function fillVideoThumbnails(node: DocNode, thumbnails: ReadonlyMap<string, string>): void {
  if (node.type === 'video' && node.attrs && !node.attrs.thumbnail) {
    const url = typeof node.attrs.url === 'string' ? node.attrs.url : '';
    const video = parseVideoUrl(url);
    const thumbnail = video && thumbnails.get(`${video.provider}-${video.id}`);
    if (thumbnail) node.attrs.thumbnail = thumbnail;
  }
  for (const child of node.content ?? []) fillVideoThumbnails(child, thumbnails);
}

// --- The importer -----------------------------------------------------------

export function createSiteImporter(deps: {
  db: Db;
  settings: SettingsService;
  appearance: AppearanceService;
  spaces: SpacesService;
  pages: PagesService;
  tags: TagsService;
  media: MediaService;
  repository: PortabilityRepository;
  clock: Clock;
  warn?: (message: string, error: unknown) => void;
}): SiteImporter {
  return {
    canImport: () => deps.repository.isEmpty(),

    async importZip(actor, zipFile) {
      assertCan(actor, 'site.transfer');
      if (!deps.repository.isEmpty()) throw badRequest('portability.errors.notEmpty');

      const zip = await openZip(zipFile);
      try {
        const entries = await listEntries(zip);
        const entry = (name: string, max: number): yauzl.Entry => {
          const found = entries.get(name);
          if (!found) throw badRequest('portability.errors.missingFile', { params: { name } });
          if (found.uncompressedSize > max) {
            throw badRequest('portability.errors.fileTooLarge', { params: { name } });
          }
          return found;
        };
        const read = (name: string, max: number) => readEntry(zip, entry(name, max));

        if (!entries.has(SITE_FILE)) throw badRequest('portability.errors.noSiteFile');
        const site = parseSiteFile(await read(SITE_FILE, SITE_FILE_MAX));

        // --- Check everything before writing anything ---------------------
        const used = new Set<string>();
        const claim = (name: string): void => {
          if (used.has(name))
            throw badRequest('portability.errors.duplicate', { params: { name } });
          used.add(name);
        };

        const spaceSlugs = new Set<string>();
        const markdown = new Map<string, ImportedPage>();
        let pageCount = 0;
        for (const space of site.spaces) {
          if (RESERVED_SPACE_SLUGS.has(space.slug) || spaceSlugs.has(space.slug)) {
            throw badRequest('portability.errors.spaceSlug', { params: { slug: space.slug } });
          }
          spaceSlugs.add(space.slug);
          const checkSiblings = (siblings: readonly PageEntry[]): void => {
            const slugs = new Set<string>();
            for (const page of siblings) {
              if (slugs.has(page.slug)) {
                throw badRequest('portability.errors.pageSlug', { params: { slug: page.slug } });
              }
              slugs.add(page.slug);
            }
          };
          checkSiblings(space.pages);
          const files: string[] = [];
          walkPages(space.pages, (page, _parent, depth) => {
            if (depth > MAX_DEPTH) throw badRequest('portability.errors.tooDeep');
            if (++pageCount > MAX_PAGES) throw badRequest('portability.errors.tooMany');
            checkSiblings(page.children);
            for (const name of [page.file, page.draftFile]) {
              if (name === undefined) continue;
              claim(name);
              entry(name, MARKDOWN_MAX);
              files.push(name);
            }
          });
          for (const name of files) {
            let source: string;
            try {
              source = utf8.decode(await read(name, MARKDOWN_MAX));
            } catch (error) {
              if (error instanceof AppError) throw error;
              throw badRequest('portability.errors.notText', { params: { name }, cause: error });
            }
            markdown.set(name, fromMarkdown(source));
          }
        }

        for (const item of site.media) {
          claim(item.file);
          entry(item.file, IMAGE_MAX);
        }
        for (const name of [site.brand.logo, site.brand.favicon]) {
          if (name !== null) entry(name, BRAND_MAX);
        }
        for (const redirect of site.redirects) {
          if (!markdown.has(redirect.page)) {
            throw badRequest('portability.errors.missingFile', { params: { name: redirect.page } });
          }
        }
        const settings = readSettings(site, deps.appearance.look());

        // --- Images ----------------------------------------------------------
        const now = deps.clock();
        const stored: number[] = [];
        const thumbnails = new Map<string, string>();
        const removeImages = async (): Promise<void> => {
          for (const id of stored) {
            try {
              await deps.media.delete(actor, id);
            } catch (error) {
              deps.warn?.(`import: could not remove image ${String(id)}`, error);
            }
          }
        };
        try {
          for (const item of site.media) {
            const filename = item.file.slice('media/'.length);
            let image;
            try {
              image = await deps.media.importImage(actor, {
                data: await read(item.file, IMAGE_MAX),
                filename,
                originalName: item.originalName,
                alt: item.alt,
                createdAt: item.createdAt ?? now,
              });
            } catch (error) {
              if (error instanceof AppError && error.messageKey === 'media.errors.notAnImage') {
                throw badRequest('portability.errors.badImage', {
                  params: { name: item.file },
                  cause: error,
                });
              }
              throw error;
            }
            stored.push(image.id);
            thumbnails.set(image.originalName, image.url);
          }

          // --- Everything else, all or nothing ------------------------------
          const content = (name: string, fallbackTitle: string) => {
            const page = markdown.get(name);
            if (!page) throw badRequest('portability.errors.missingFile', { params: { name } });
            fillVideoThumbnails(page.doc, thumbnails);
            return {
              title: page.title ?? fallbackTitle,
              description: page.description,
              doc: page.doc as unknown as Record<string, unknown>,
            };
          };

          deps.db.transaction(() => {
            const pageIds = new Map<string, number>();
            for (const space of site.spaces) {
              const created = deps.spaces.create(actor, {
                title: space.title,
                slug: space.slug,
                description: space.description,
                icon: space.icon ?? '',
                visibility: space.visibility,
              });
              const parents = new Map<PageEntry, number>();
              walkPages(space.pages, (page, parent) => {
                const main = content(page.file, page.slug);
                const parentId = parent ? (parents.get(parent) ?? null) : null;
                const id = deps.pages.create(actor, {
                  spaceId: created.id,
                  parentId,
                  title: main.title,
                });
                parents.set(page, id);
                pageIds.set(page.file, id);
                deps.pages.updateMeta(actor, id, {
                  title: main.title,
                  slug: page.slug,
                  description: main.description,
                });
                deps.pages.saveDraft(actor, id, main);

                let publishedAt = page.publishedAt;
                if (
                  page.status === 'scheduled' &&
                  page.publishAt !== undefined &&
                  page.publishAt > now
                ) {
                  deps.pages.schedule(actor, id, page.publishAt);
                } else if (page.status !== 'draft') {
                  deps.pages.publish(actor, id);
                  // A scheduled page whose time has passed went live then.
                  if (page.status === 'scheduled') publishedAt = page.publishAt ?? publishedAt;
                }
                if (page.draftFile !== undefined) {
                  deps.pages.saveDraft(actor, id, content(page.draftFile, main.title));
                }
                deps.repository.keepDates(id, {
                  createdAt: page.createdAt,
                  publishedAt: page.status === 'draft' ? undefined : publishedAt,
                  draftToo: page.draftFile === undefined,
                });
                if (page.tags.length > 0) deps.tags.setForPage(actor, id, page.tags.join(', '));
              });
            }

            for (const redirect of site.redirects) {
              const pageId = pageIds.get(redirect.page);
              if (pageId !== undefined) deps.repository.addRedirect(redirect.from, pageId, now);
            }
            for (const { def, value } of settings.plain) deps.settings.set(def, value);
            deps.appearance.save(actor, settings.look);
          })();
        } catch (error) {
          // Cached values may come from the rolled-back transaction.
          deps.settings.invalidate();
          await removeImages();
          throw error;
        }

        // --- Logo and favicon -------------------------------------------------
        let brandFailed = false;
        try {
          if (site.brand.logo !== null) {
            await deps.appearance.setLogo(actor, await read(site.brand.logo, BRAND_MAX));
          }
          if (site.brand.favicon !== null) {
            await deps.appearance.setFavicon(actor, await read(site.brand.favicon, BRAND_MAX));
          }
          // With a logo, the name can be hidden again if the export had it so.
          deps.settings.set(showSiteName, settings.look.showName || !deps.appearance.hasLogo());
        } catch (error) {
          brandFailed = true;
          deps.warn?.('import: logo or favicon could not be used', error);
        }

        return { spaces: site.spaces.length, pages: pageCount, images: stored.length, brandFailed };
      } finally {
        zip.close();
      }
    },
  };
}
