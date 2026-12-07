/**
 * Looks up a YouTube or Vimeo video for the editor's video block: its title,
 * and a thumbnail stored in our own media library, so readers never contact
 * the video site just by opening a page.
 *
 * This is the only place the server makes requests of its own, so they are
 * kept narrow:
 *  - only to fixed addresses: each site's oEmbed endpoint, and thumbnails on
 *    the sites' image hosts (i.ytimg.com, i.vimeocdn.com) over HTTPS
 *  - no redirects, an 8-second timeout, and a size cap on every answer
 *  - thumbnails go through the same checks and re-encoding as any upload
 *
 * If the site can't be reached, the video is still added, without a
 * thumbnail. If the site says the video doesn't exist or can't be embedded,
 * the editor is told, since it wouldn't play for readers either.
 */
import { z } from 'zod';
import { AppError, badRequest } from '../../shared/errors.js';
import type { Actor } from '../../shared/types.js';
import { assertCan } from '../auth/permissions.js';
import { VIDEO_TITLE_MAX } from '../../content/blocks/video.js';
import { parseVideoUrl, videoWatchUrl, type VideoRef } from '../../content/video.js';
import type { WebFetch } from '../../shared/web.js';
import type { MediaService } from './media.service.js';

export type { WebFetch } from '../../shared/web.js';

export interface VideoDetails {
  /** The link, tidied (e.g. a youtu.be link becomes a youtube.com one). */
  url: string;
  title: string;
  /** Our own /media/ address, or null when no thumbnail could be fetched. */
  thumbnail: string | null;
}

export interface VideoLookup {
  lookup(actor: Actor, url: string): Promise<VideoDetails>;
}

const TIMEOUT_MS = 8000;
const MAX_JSON_BYTES = 64 * 1024;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const THUMBNAIL_HOSTS = new Set(['i.ytimg.com', 'i.vimeocdn.com']);

const oembedAnswer = z.object({
  title: z.string().optional().catch(undefined),
  thumbnail_url: z.string().optional().catch(undefined),
});

/** The site's own description of the video, asked for without the start time. */
function oembedUrl(video: VideoRef): string {
  const page = encodeURIComponent(videoWatchUrl({ ...video, start: 0 }));
  return video.provider === 'youtube'
    ? `https://www.youtube.com/oembed?format=json&url=${page}`
    : `https://vimeo.com/api/oembed.json?url=${page}`;
}

function isThumbnailHost(raw: string): boolean {
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && THUMBNAIL_HOSTS.has(url.hostname) && !url.port;
  } catch {
    return false;
  }
}

/** Thumbnails to try, best first. */
function thumbnailCandidates(video: VideoRef, fromSite: string | undefined): string[] {
  const list: string[] = [];
  if (video.provider === 'youtube') {
    // Full HD-ish where the video has it; oEmbed's own is 480×360 with black bars.
    list.push(`https://i.ytimg.com/vi/${video.id}/maxresdefault.jpg`);
  } else if (fromSite && /_\d+x\d+$/.test(fromSite)) {
    // Vimeo serves any size; oEmbed suggests a small one.
    list.push(fromSite.replace(/_\d+x\d+$/, '_1280x720'));
  }
  if (fromSite) list.push(fromSite);
  return [...new Set(list)].filter(isThumbnailHost);
}

class TooLarge extends Error {}

/** GET with our limits. Returns the status, and the body only for 200. */
async function get(
  fetch: WebFetch,
  url: string,
  maxBytes: number,
): Promise<{ status: number; body: Buffer }> {
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { accept: 'application/json, image/*' },
  });
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel();
    return { status: response.status, body: Buffer.alloc(0) };
  }
  if (Number(response.headers.get('content-length') ?? 0) > maxBytes) {
    await response.body.cancel();
    throw new TooLarge();
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = (response.body as ReadableStream<Uint8Array>).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new TooLarge();
    }
    chunks.push(value);
  }
  return { status: 200, body: Buffer.concat(chunks) };
}

export function createVideoLookup(deps: {
  media: MediaService;
  fetch: WebFetch;
  warn?: (message: string, error: unknown) => void;
}): VideoLookup {
  /** The oEmbed answer, or undefined if the site couldn't be asked. */
  const describe = async (video: VideoRef): Promise<z.infer<typeof oembedAnswer> | undefined> => {
    let answer: { status: number; body: Buffer };
    try {
      answer = await get(deps.fetch, oembedUrl(video), MAX_JSON_BYTES);
    } catch (error) {
      deps.warn?.(`video lookup: ${video.provider} could not be reached`, error);
      return undefined;
    }
    // 400/401/403/404: private, deleted, or embedding turned off by its owner.
    if (answer.status >= 400 && answer.status < 500) throw badRequest('video.errors.notFound');
    if (answer.status !== 200) return undefined;
    try {
      return oembedAnswer.parse(JSON.parse(answer.body.toString('utf8')));
    } catch {
      return undefined;
    }
  };

  /** Fetches and stores the first thumbnail that works; reuses one stored before. */
  const storeThumbnail = async (
    actor: Actor,
    video: VideoRef,
    candidates: string[],
    title: string,
  ): Promise<string | null> => {
    const name = `${video.provider}-${video.id}`;
    const stored = deps.media.list(name, 1, 10).items.find((m) => m.originalName === name);
    if (stored) return stored.url;
    for (const url of candidates) {
      try {
        const answer = await get(deps.fetch, url, MAX_IMAGE_BYTES);
        if (answer.status !== 200) continue;
        const media = await deps.media.upload(actor, { data: answer.body, originalName: name });
        if (title) deps.media.setAlt(actor, media.id, title);
        return media.url;
      } catch (error) {
        if (error instanceof AppError && error.code === 'FORBIDDEN') throw error;
        deps.warn?.(`video lookup: thumbnail ${url} failed`, error);
      }
    }
    return null;
  };

  return {
    async lookup(actor, raw) {
      assertCan(actor, 'content.edit');
      const video = parseVideoUrl(raw);
      if (!video) throw badRequest('video.errors.unsupported');
      const about = await describe(video);
      const title = (about?.title ?? '').replace(/\s+/g, ' ').trim().slice(0, VIDEO_TITLE_MAX);
      const thumbnail = await storeThumbnail(
        actor,
        video,
        thumbnailCandidates(video, about?.thumbnail_url),
        title,
      );
      return { url: videoWatchUrl(video), title, thumbnail };
    },
  };
}
