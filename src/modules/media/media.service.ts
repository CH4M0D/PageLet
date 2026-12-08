/**
 * The media library: upload, list, describe (alt text) and delete images.
 *
 * Uploads are checked and re-encoded by image-processor.ts and stored under
 * random names, so the name someone uploads with never becomes a path or a
 * URL. Deleting an image that pages still use is allowed, but the library
 * shows a warning first (see `usedBy`).
 */
import { randomBytes } from 'node:crypto';
import { mediaFilenames } from '../../content/media-refs.js';
import { AppError, badRequest, notFound } from '../../shared/errors.js';
import type { Clock } from '../../shared/time.js';
import type { Actor } from '../../shared/types.js';
import { assertCan } from '../auth/permissions.js';
import { processImage, type ProcessedImage } from './image-processor.js';
import type { PageMediaUse } from '../pages/pages.service.js';
import type { Media, MediaRepository, MediaUse } from './media.repository.js';
import { MEDIA_FILENAME, thumbnailName, type MediaStorage } from './media.storage.js';

export const MEDIA_PAGE_SIZE = 48;
export const ALT_MAX = 500;
const ORIGINAL_NAME_MAX = 200;

export interface MediaView extends Media {
  url: string;
  thumbnailUrl: string;
}

export interface MediaPage {
  items: MediaView[];
  total: number;
  page: number;
  pages: number;
}

export interface MediaService {
  upload(actor: Actor, file: { data: Buffer; originalName: string }): Promise<MediaView>;
  /**
   * For importing a site: stores an image under the name it had before, so
   * pages that show it keep working. Checked and re-encoded like any upload;
   * the name's extension must match what the image really is.
   */
  importImage(actor: Actor, file: ImportedImage): Promise<MediaView>;
  get(id: number): MediaView;
  list(query: string, page: number, pageSize?: number): MediaPage;
  totals(): { count: number; bytes: number };
  setAlt(actor: Actor, id: number, alt: string): MediaView;
  usedBy(id: number): MediaUse[];
  delete(actor: Actor, id: number): Promise<void>;
  /** For the pages service: records the images a page's draft and published version use. */
  trackPage(pageId: number, use: PageMediaUse): void;
  exists(filename: string): boolean;
  /** Pages whose published version shows this file (for deciding who may open it). */
  publishedPageIds(filename: string): number[];
}

export interface ImportedImage {
  data: Buffer;
  filename: string;
  originalName: string;
  alt: string;
  createdAt: number;
}

export const mediaUrl = (filename: string): string => `/media/${filename}`;

function toView(media: Media): MediaView {
  return {
    ...media,
    url: mediaUrl(media.filename),
    thumbnailUrl: `/media/thumbs/${thumbnailName(media.filename)}`,
  };
}

/** A display name only: no folders, no control characters, not too long. */
function cleanOriginalName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return cleaned.slice(0, ORIGINAL_NAME_MAX) || 'image';
}

export function createMediaService(deps: {
  repository: MediaRepository;
  storage: MediaStorage;
  clock: Clock;
  /** Logs problems that shouldn't stop the request, like a file already gone. */
  warn?: (message: string, error: unknown) => void;
}): MediaService {
  const { repository } = deps;

  const find = (id: number): Media => {
    const media = repository.findById(id);
    if (!media) throw notFound();
    return media;
  };

  const store = async (
    actor: Actor,
    image: ProcessedImage,
    file: { filename: string; originalName: string; alt: string; createdAt: number },
  ): Promise<MediaView> => {
    await deps.storage.write(file.filename, image.data, image.thumbnail);
    try {
      const id = repository.create(
        {
          filename: file.filename,
          originalName: cleanOriginalName(file.originalName),
          mime: image.mime,
          size: image.data.length,
          width: image.width,
          height: image.height,
          alt: file.alt.replace(/\s+/g, ' ').trim().slice(0, ALT_MAX),
          uploadedBy: actor.id,
        },
        file.createdAt,
      );
      return toView(find(id));
    } catch (error) {
      await deps.storage.remove(file.filename);
      throw error;
    }
  };

  return {
    async upload(actor, file) {
      assertCan(actor, 'media.manage');
      const image = await processImage(file.data);
      const filename = `${randomBytes(12).toString('hex')}.${image.ext}`;
      return store(actor, image, { ...file, filename, alt: '', createdAt: deps.clock() });
    },

    async importImage(actor, file) {
      assertCan(actor, 'media.manage');
      if (!MEDIA_FILENAME.test(file.filename)) throw badRequest('media.errors.notAnImage');
      const image = await processImage(file.data);
      if (!file.filename.endsWith(`.${image.ext}`)) throw badRequest('media.errors.notAnImage');
      return store(actor, image, file);
    },

    get: (id) => toView(find(id)),

    list(query, page, pageSize = MEDIA_PAGE_SIZE) {
      const q = query.trim();
      const total = repository.count(q);
      const pages = Math.max(1, Math.ceil(total / pageSize));
      const current = Math.min(Math.max(1, page), pages);
      return {
        items: repository.list(q, pageSize, (current - 1) * pageSize).map(toView),
        total,
        page: current,
        pages,
      };
    },

    totals: () => repository.totals(),

    setAlt(actor, id, alt) {
      assertCan(actor, 'media.manage');
      find(id);
      const text = alt.replace(/\s+/g, ' ').trim();
      if (text.length > ALT_MAX) {
        throw new AppError('VALIDATION', 'validation.tooLong', { params: { max: ALT_MAX } });
      }
      repository.setAlt(id, text);
      return toView(find(id));
    },

    usedBy: (id) => {
      find(id);
      return repository.usedBy(id);
    },

    async delete(actor, id) {
      assertCan(actor, 'media.manage');
      const media = find(id);
      repository.delete(id);
      try {
        await deps.storage.remove(media.filename);
      } catch (error) {
        // The record is gone either way; a leftover file only wastes space.
        deps.warn?.(`could not delete ${media.filename}`, error);
      }
    },

    trackPage(pageId, use) {
      const withImage = (files: string[], image: string | null) =>
        image && !files.includes(image) ? [...files, image] : files;
      repository.setPageUsage(pageId, {
        draft: withImage(mediaFilenames([use.draft]), use.draftImage),
        published: withImage(mediaFilenames([use.published]), use.publishedImage),
      });
    },

    publishedPageIds: (filename) => repository.publishedPageIds(filename),
    exists: (filename) => repository.exists(filename),
  };
}
