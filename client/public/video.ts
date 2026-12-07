/**
 * Videos load only when the reader asks: pressing play swaps the thumbnail
 * for the YouTube or Vimeo player. Until then the page has made no request
 * to either site. Without JavaScript the play link opens the video's own page,
 * and Ctrl/Cmd-click still opens it in a new tab.
 */
import { VIDEO_EMBED_ORIGINS } from '../../src/content/video.js';

export function initVideos(): void {
  document.addEventListener('click', (event) => {
    const play = event.target instanceof Element ? event.target.closest('[data-video-play]') : null;
    if (!(play instanceof HTMLAnchorElement)) return;
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)
      return;
    const player = play.closest<HTMLElement>('[data-video-src]');
    const src = player?.dataset.videoSrc ?? '';
    // The page is rendered by our server, but check anyway: only known players.
    if (!player || !VIDEO_EMBED_ORIGINS.some((origin) => src.startsWith(`${origin}/`))) return;
    event.preventDefault();

    const frame = document.createElement('iframe');
    frame.className = 'video__frame';
    frame.src = src;
    frame.title = player.dataset.videoTitle ?? '';
    frame.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    frame.allowFullscreen = true;
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    player.replaceChildren(frame);
    player.classList.add('video__player--playing');
    frame.focus();
  });
}
