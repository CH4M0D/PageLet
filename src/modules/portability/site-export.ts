/**
 * "Export everything": the whole site as a .zip (see site-archive.ts for the
 * layout). The zip is streamed as it is made, so a large media library
 * doesn't have to fit in memory.
 *
 * Each page's Markdown is what readers see: the published version of a live
 * page, the draft of a page that was never published. Unpublished changes to
 * a live page go in a .draft.md beside it, so nothing is lost.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import yazl from 'yazl';
import { toMarkdown } from '../../content/markdown-export.js';
import { slugify } from '../../shared/slug.js';
import type { Clock } from '../../shared/time.js';
import type { TreeNode } from '../../shared/tree.js';
import type { Actor } from '../../shared/types.js';
import { assertCan } from '../auth/permissions.js';
import { faviconImages, logoImage } from '../appearance/appearance.settings.js';
import type { MediaService } from '../media/media.service.js';
import { pageState } from '../pages/page-state.js';
import type { PageSummary } from '../pages/pages.repository.js';
import type { PagesService } from '../pages/pages.service.js';
import type { SettingsService } from '../settings/settings.service.js';
import { siteName } from '../settings/site.settings.js';
import type { SpacesService } from '../spaces/spaces.service.js';
import type { TagsService } from '../tags/tags.service.js';
import type { PortabilityRepository } from './portability.repository.js';
import {
  FORMAT,
  PORTABLE_SETTINGS,
  README,
  README_FILE,
  SITE_FILE,
  type SiteFileJson,
} from './site-archive.js';

type PageEntryJson = SiteFileJson['spaces'][number]['pages'] extends (infer T)[] | undefined
  ? T
  : never;

export interface SiteExport {
  filename: string;
  stream: NodeJS.ReadableStream;
}

export interface SiteExporter {
  export(actor: Actor): SiteExport;
}

const iso = (ms: number): string => new Date(ms).toISOString();
const MEDIA_BATCH = 500;

export function createSiteExporter(deps: {
  settings: SettingsService;
  spaces: SpacesService;
  pages: PagesService;
  tags: TagsService;
  media: MediaService;
  repository: PortabilityRepository;
  mediaDir: string;
  brandDir: string;
  version: string;
  clock: Clock;
}): SiteExporter {
  return {
    export(actor) {
      assertCan(actor, 'site.transfer');
      const now = deps.clock();
      const zip = new yazl.ZipFile();
      const mtime = new Date(now);
      // Entries are added once site.json is known, so it can go first.
      const entries: (() => void)[] = [];
      const text = (name: string, content: string): void => {
        entries.push(() => {
          zip.addBuffer(Buffer.from(content, 'utf8'), name, { mtime });
        });
      };
      const addFile = (real: string, name: string): void => {
        // Images are already compressed: stored as they are.
        entries.push(() => {
          zip.addFile(real, name, { compress: false, mtime });
        });
      };

      const fileOf = new Map<number, string>();
      const pageEntry = (node: TreeNode<PageSummary>, folder: string): PageEntryJson => {
        const page = deps.pages.get(node.id);
        const base = `${folder}/${node.slug}`;
        const file = `${base}.md`;
        fileOf.set(page.id, file);
        const state = pageState(page, now);
        const live = state !== 'draft' && page.publishedJson !== null;
        const draft = { title: page.title, description: page.description };

        let draftFile: string | undefined;
        if (live) {
          text(
            file,
            toMarkdown(page.publishedJson ?? '', {
              title: page.publishedTitle ?? page.title,
              description: page.publishedDescription ?? '',
            }),
          );
          // Edits saved after publishing (or scheduling) that readers don't see yet.
          if (page.publishedAt !== null && page.draftUpdatedAt > page.publishedAt) {
            draftFile = `${base}.draft.md`;
            text(draftFile, toMarkdown(page.draftJson, draft));
          }
        } else {
          text(file, toMarkdown(page.draftJson, draft));
        }

        const entry: PageEntryJson = {
          file,
          slug: page.slug,
          status: live ? (state === 'scheduled' ? 'scheduled' : 'published') : 'draft',
          createdAt: iso(page.createdAt),
          tags: deps.tags.forPage(page.id).map((tag) => tag.name),
          children: node.children.map((child) => pageEntry(child, base)),
        };
        if (draftFile) entry.draftFile = draftFile;
        if (live && page.publishedAt !== null) entry.publishedAt = iso(page.publishedAt);
        if (state === 'scheduled' && page.publishAt !== null) entry.publishAt = iso(page.publishAt);
        return entry;
      };

      const spaces = deps.spaces.list().map((space) => ({
        slug: space.slug,
        title: space.title,
        description: space.description,
        icon: space.icon,
        visibility: space.visibility,
        pages: deps.pages.tree(space.id).map((node) => pageEntry(node, `pages/${space.slug}`)),
      }));

      // Images, oldest first, skipping any whose file has gone missing.
      const media: NonNullable<SiteFileJson['media']> = [];
      const total = deps.media.totals().count;
      for (let page = 1; (page - 1) * MEDIA_BATCH < total; page++) {
        for (const item of deps.media.list('', page, MEDIA_BATCH).items) {
          const real = path.join(deps.mediaDir, item.filename);
          if (!existsSync(real)) continue;
          media.push({
            file: `media/${item.filename}`,
            originalName: item.originalName,
            alt: item.alt,
            createdAt: iso(item.createdAt),
          });
          addFile(real, `media/${item.filename}`);
        }
      }
      media.reverse();

      const brandFile = (name: string | undefined): string | null => {
        if (!name || !existsSync(path.join(deps.brandDir, name))) return null;
        addFile(path.join(deps.brandDir, name), `brand/${name}`);
        return `brand/${name}`;
      };
      const logo = deps.settings.get(logoImage);
      const favicon = deps.settings.get(faviconImages);

      const site: SiteFileJson = {
        format: FORMAT,
        app: 'pagelet',
        version: deps.version,
        exportedAt: iso(now),
        settings: Object.fromEntries(
          PORTABLE_SETTINGS.map((def) => [def.key, deps.settings.get(def)]),
        ),
        // The favicon is remade from its largest size.
        brand: { logo: brandFile(logo?.file), favicon: brandFile(favicon?.large) },
        spaces,
        media,
        redirects: deps.repository.redirects().flatMap(({ fromPath, pageId }) => {
          const page = fileOf.get(pageId);
          return page ? [{ from: fromPath, page }] : [];
        }),
      };

      // site.json and the README first, so they are easy to find.
      zip.addBuffer(Buffer.from(`${JSON.stringify(site, null, 2)}\n`, 'utf8'), SITE_FILE, {
        mtime,
      });
      zip.addBuffer(Buffer.from(README, 'utf8'), README_FILE, { mtime });
      for (const add of entries) add();
      zip.end();

      const date = iso(now).slice(0, 10).replace(/-/g, '');
      return {
        filename: `${slugify(deps.settings.get(siteName), 'site')}-export-${date}.zip`,
        stream: zip.outputStream,
      };
    },
  };
}
