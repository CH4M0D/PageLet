/**
 * Serves uploaded images, only to people allowed to see them:
 *  - signed-in users: every image (the editor and media library need them)
 *  - everyone else: only images that a page they can see shows in its
 *    published version. Images used only in drafts, on unpublished or
 *    scheduled pages, in private spaces, or nowhere at all get the same 404
 *    as a file that doesn't exist, so nothing can be learned from guessing.
 *  - thumbnails: signed-in users only (only the admin uses them)
 *
 * Because access can change (a page is unpublished), browsers must check
 * back each time; the file name never changes, so it doubles as an ETag and
 * a repeat visit costs a 304 with no body.
 */
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { MEDIA_FILENAME } from '../modules/media/media.storage.js';
import type { MediaService } from '../modules/media/media.service.js';
import { notFound } from '../shared/errors.js';
import type { PublicService } from './public.service.js';

const THUMBNAIL_NAME = /^[a-f0-9]{24}\.webp$/;

const CONTENT_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
};

async function sendImage(
  request: FastifyRequest,
  reply: FastifyReply,
  file: string,
  name: string,
): Promise<FastifyReply> {
  let size: number;
  try {
    const info = await stat(file);
    if (!info.isFile()) throw notFound();
    size = info.size;
  } catch {
    throw notFound();
  }
  const etag = `"${name}"`;
  reply
    .header(
      'cache-control',
      request.auth ? 'private, no-cache' : 'public, max-age=0, must-revalidate',
    )
    .header('etag', etag)
    .header('vary', 'Cookie');
  if (request.headers['if-none-match'] === etag) return reply.status(304).send();
  const ext = name.slice(name.lastIndexOf('.') + 1);
  return reply
    .type(CONTENT_TYPES[ext] ?? 'application/octet-stream')
    .header('content-length', size)
    .send(createReadStream(file));
}

export function mediaFileRoutes(deps: {
  media: MediaService;
  publicSite: PublicService;
  dir: string;
}): FastifyPluginAsync {
  const ANONYMOUS = { signedIn: false };

  /** Whether someone who isn't signed in may open this file. */
  const isPublic = (filename: string): boolean =>
    deps.media
      .publishedPageIds(filename)
      .some((pageId) => deps.publicSite.canSee(ANONYMOUS, pageId));

  return async (app) => {
    app.get('/media/:file', async (request, reply) => {
      const { file } = request.params as { file: string };
      if (!MEDIA_FILENAME.test(file)) throw notFound();
      if (!request.auth && !isPublic(file)) throw notFound();
      return sendImage(request, reply, path.join(deps.dir, file), file);
    });

    app.get('/media/thumbs/:file', async (request, reply) => {
      const { file } = request.params as { file: string };
      if (!request.auth || !THUMBNAIL_NAME.test(file)) throw notFound();
      return sendImage(request, reply, path.join(deps.dir, 'thumbs', file), file);
    });
  };
}
