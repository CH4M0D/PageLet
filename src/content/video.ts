/**
 * Video links: which ones a page may embed, and the addresses we build from
 * them. Used by the renderer, the Markdown importer, the editor and the
 * public page script, so it has no server-only imports.
 *
 * Only YouTube and Vimeo are accepted. A link is reduced to the provider, the
 * video id (plus Vimeo's privacy hash for unlisted videos) and a start time;
 * every URL we output is rebuilt from those parts, never copied from input.
 * Players load from the privacy-friendly hosts (youtube-nocookie.com, and
 * Vimeo with dnt=1), and only after the reader presses play.
 */

export const VIDEO_PROVIDERS = { youtube: 'YouTube', vimeo: 'Vimeo' } as const;
export type VideoProvider = keyof typeof VIDEO_PROVIDERS;

export interface VideoRef {
  provider: VideoProvider;
  id: string;
  /** Vimeo's privacy hash for unlisted videos, or ''. */
  hash: string;
  /** Seconds from the start, 0 for none. */
  start: number;
}

/** Where players are loaded from: the CSP's frame-src, and checked again by the page script. */
export const VIDEO_EMBED_ORIGINS = ['https://www.youtube-nocookie.com', 'https://player.vimeo.com'];

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const VIMEO_ID = /^\d{1,12}$/;
const VIMEO_HASH = /^[0-9a-f]{6,20}$/;
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);
const VIMEO_HOSTS = new Set(['vimeo.com', 'www.vimeo.com']);
const MAX_START = 24 * 60 * 60;

/** "90", "90s", "1m30s" or "1h2m3s" → seconds; anything else → 0. */
function seconds(raw: string | null | undefined): number {
  if (!raw) return 0;
  if (/^\d+$/.test(raw)) return Math.min(Number(raw), MAX_START);
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(raw);
  if (!match) return 0;
  const total = Number(match[1] ?? 0) * 3600 + Number(match[2] ?? 0) * 60 + Number(match[3] ?? 0);
  return Math.min(total, MAX_START);
}

function youtube(url: URL, host: string, parts: string[]): VideoRef | undefined {
  let id: string | null | undefined;
  if (host === 'youtu.be') id = parts.length === 1 ? parts[0] : undefined;
  else if (parts[0] === 'watch' && parts.length === 1) id = url.searchParams.get('v');
  else if (['embed', 'shorts', 'live', 'v'].includes(parts[0] ?? '') && parts.length === 2)
    id = parts[1];
  if (!id || !YOUTUBE_ID.test(id)) return undefined;
  const fromHash = new URLSearchParams(url.hash.slice(1)).get('t');
  const start = seconds(url.searchParams.get('t') ?? url.searchParams.get('start') ?? fromHash);
  return { provider: 'youtube', id, hash: '', start };
}

function vimeo(url: URL, host: string, parts: string[]): VideoRef | undefined {
  let id: string | undefined;
  let hash = url.searchParams.get('h') ?? '';
  if (host === 'player.vimeo.com') {
    if (parts[0] === 'video' && parts.length === 2) id = parts[1];
  } else {
    // vimeo.com/123, /123/abcdef1234, /channels/x/123, /groups/x/videos/123…
    const index = parts.findLastIndex((part) => VIMEO_ID.test(part));
    const rest = parts.slice(index + 1);
    if (index >= 0 && rest.length <= 1) {
      id = parts[index];
      if (rest[0]) hash = rest[0];
    }
  }
  if (!id || !VIMEO_ID.test(id) || (hash !== '' && !VIMEO_HASH.test(hash))) return undefined;
  const start = seconds(
    new URLSearchParams(url.hash.slice(1)).get('t') ?? url.searchParams.get('t'),
  );
  return { provider: 'vimeo', id, hash, start };
}

/** The video a link points to, or undefined if it isn't a YouTube or Vimeo video link. */
export function parseVideoUrl(raw: string): VideoRef | undefined {
  const text = raw.trim();
  if (text === '' || text.length > 2048 || /\s/.test(text)) return undefined;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return undefined;
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.port)
    return undefined;
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);
  if (host === 'youtu.be' || YOUTUBE_HOSTS.has(host)) return youtube(url, host, parts);
  if (host === 'player.vimeo.com' || VIMEO_HOSTS.has(host)) return vimeo(url, host, parts);
  return undefined;
}

/** The video's own page, e.g. for readers without JavaScript and for Markdown. */
export function videoWatchUrl(video: VideoRef): string {
  if (video.provider === 'youtube') {
    return `https://www.youtube.com/watch?v=${video.id}${video.start ? `&t=${String(video.start)}s` : ''}`;
  }
  const hash = video.hash ? `/${video.hash}` : '';
  return `https://vimeo.com/${video.id}${hash}${video.start ? `#t=${String(video.start)}s` : ''}`;
}

/** The player, which starts playing as it loads (the reader has just pressed play). */
export function videoEmbedUrl(video: VideoRef): string {
  if (video.provider === 'youtube') {
    const start = video.start ? `&start=${String(video.start)}` : '';
    return `https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1${start}`;
  }
  const hash = video.hash ? `h=${video.hash}&` : '';
  const start = video.start ? `#t=${String(video.start)}s` : '';
  return `https://player.vimeo.com/video/${video.id}?${hash}dnt=1&autoplay=1${start}`;
}
