/**
 * The media library in the admin (/admin/media), plus the JSON API that the
 * library's script and the editor's image picker call.
 *
 * Every screen works without JavaScript: the upload form posts files
 * directly, and alt text and delete are ordinary forms. With JavaScript,
 * files can also be dropped or pasted, and they upload one by one.
 */
import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { MessageKey, MessageParams } from '../../i18n/index.js';
import { AppError } from '../../shared/errors.js';
import { setFlash } from '../../shared/flash.js';
import { formatBytes } from '../../shared/format.js';
import { readUploads } from '../../shared/uploads.js';
import { currentUser } from '../auth/session.js';
import type { SettingsService } from '../settings/settings.service.js';
import { idParam } from '../spaces/spaces.schemas.js';
import { maxUploadMb } from './media.settings.js';
import { ALT_MAX, type MediaService } from './media.service.js';
import type { VideoLookup } from './video-lookup.js';

/** Files per request from the plain upload form; scripts send one at a time. */
const FORM_FILES = 20;
const UPLOAD_RATE = { max: 120, timeWindow: '1 minute' };
/** Each lookup makes requests to another site; keep that modest. */
const VIDEO_RATE = { max: 30, timeWindow: '1 minute' };

const listQuery = z.object({
  q: z.string().max(200).default(''),
  page: z.coerce.number().int().min(1).max(100_000).default(1).catch(1),
});

const altBody = z.object({
  alt: z
    .string()
    .max(ALT_MAX * 2)
    .default(''),
});

const videoBody = z.object({ url: z.string().max(2048) });

export function mediaRoutes(deps: {
  media: MediaService;
  videos: VideoLookup;
  settings: SettingsService;
}): FastifyPluginAsync {
  const { media } = deps;
  const maxBytes = () => deps.settings.get(maxUploadMb) * 1024 * 1024;

  const renderLibrary = (
    reply: FastifyReply,
    query: z.infer<typeof listQuery>,
    error?: { key: MessageKey; params?: MessageParams | undefined },
  ) => {
    const t = reply.locals?.t;
    return reply
      .status(error ? (error.key === 'media.errors.tooLarge' ? 413 : 400) : 200)
      .view('admin/media/library.eta', {
        query: query.q,
        result: media.list(query.q, query.page),
        totals: media.totals(),
        maxUploadMb: deps.settings.get(maxUploadMb),
        error: error && t ? t(error.key, error.params) : '',
        formatBytes,
        wide: true,
      });
  };

  return async (app) => {
    app.get('/media', async (request, reply) =>
      renderLibrary(reply, listQuery.parse(request.query)),
    );

    // The plain HTML upload form (no JavaScript needed).
    app.post(
      '/media',
      { config: { multipartForm: true, rateLimit: UPLOAD_RATE } },
      async (request, reply) => {
        const user = currentUser(request);
        try {
          const { files } = await readUploads(request, {
            maxBytes: maxBytes(),
            maxFiles: FORM_FILES,
          });
          if (files.length === 0) throw new AppError('BAD_REQUEST', 'media.errors.noFile');
          for (const file of files) {
            await media.upload(user, { data: file.data, originalName: file.filename });
          }
        } catch (error) {
          if (!(error instanceof AppError) || error.code === 'FORBIDDEN') throw error;
          return renderLibrary(
            reply,
            { q: '', page: 1 },
            {
              key: error.messageKey,
              params: error.params,
            },
          );
        }
        setFlash(reply, 'media.uploaded');
        return reply.redirect('/admin/media', 303);
      },
    );

    app.post('/media/:id', async (request, reply) => {
      const { id } = idParam.parse(request.params);
      const { alt } = altBody.parse(request.body);
      media.setAlt(currentUser(request), id, alt);
      setFlash(reply, 'media.saved');
      return reply.redirect(`/admin/media#media-${id}`, 303);
    });

    app.get('/media/:id/delete', async (request, reply) => {
      const { id } = idParam.parse(request.params);
      return reply.view('admin/media/delete.eta', {
        media: media.get(id),
        usedBy: media.usedBy(id),
      });
    });

    app.post('/media/:id/delete', async (request, reply) => {
      const { id } = idParam.parse(request.params);
      await media.delete(currentUser(request), id);
      setFlash(reply, 'media.deleted');
      return reply.redirect('/admin/media', 303);
    });

    // --- JSON API ---------------------------------------------------------

    app.get('/api/media', async (request) => {
      const query = listQuery.parse(request.query);
      return media.list(query.q, query.page, 24);
    });

    app.post('/api/media', { config: { rateLimit: UPLOAD_RATE } }, async (request) => {
      const { files } = await readUploads(request, { maxBytes: maxBytes(), maxFiles: 1 });
      const file = files[0];
      if (!file) throw new AppError('BAD_REQUEST', 'media.errors.noFile');
      return {
        media: await media.upload(currentUser(request), {
          data: file.data,
          originalName: file.filename,
        }),
      };
    });

    app.patch('/api/media/:id', async (request) => {
      const { id } = idParam.parse(request.params);
      const { alt } = altBody.parse(request.body);
      return { media: media.setAlt(currentUser(request), id, alt) };
    });

    app.delete('/api/media/:id', async (request) => {
      const { id } = idParam.parse(request.params);
      await media.delete(currentUser(request), id);
      return { ok: true };
    });

    // The editor's video block: title and a locally stored thumbnail.
    app.post('/api/videos', { config: { rateLimit: VIDEO_RATE } }, async (request) => {
      const { url } = videoBody.parse(request.body);
      return { video: await deps.videos.lookup(currentUser(request), url) };
    });
  };
}
