/**
 * Videos from YouTube or Vimeo, loaded only when the reader asks for them.
 *
 * The page shows a local thumbnail (from the media library) and a play link.
 * Nothing is requested from the video site until the reader presses play;
 * then the page script swaps in the player. Without JavaScript the link
 * opens the video on its own site.
 *
 * Attributes: url (any accepted link; rebuilt, never copied), title, and
 * thumbnail, which must be one of our own /media/ files.
 */
import { escapeHtml } from '../../shared/html.js';
import { escapeText, markdownUrl } from '../markdown-syntax.js';
import { MEDIA_SRC } from '../media-refs.js';
import { attrString, type BlockSpec } from '../types.js';
import { parseVideoUrl, videoEmbedUrl, videoWatchUrl, type VideoRef } from '../video.js';

export const VIDEO_TITLE_MAX = 200;

const cleanTitle = (raw: string): string =>
  raw.replace(/\s+/g, ' ').trim().slice(0, VIDEO_TITLE_MAX);

function videoOf(node: { attrs?: Record<string, unknown> }): VideoRef | undefined {
  return parseVideoUrl(attrString(node, 'url'));
}

export const video: BlockSpec = {
  type: 'video',
  block: true,
  render(node, ctx) {
    const ref = videoOf(node);
    if (!ref) return '';
    const title = cleanTitle(attrString(node, 'title'));
    const thumbnail = attrString(node, 'thumbnail');
    const labels = ctx.labels.video;
    const play = title ? `${labels.play}: ${title}` : labels.play;
    return (
      `<figure class="video">` +
      `<div class="video__player" data-video-src="${escapeHtml(videoEmbedUrl(ref))}"` +
      ` data-video-title="${escapeHtml(title || labels.play)}">` +
      (MEDIA_SRC.test(thumbnail)
        ? `<img class="video__thumb" src="${escapeHtml(thumbnail)}" alt="" loading="lazy" decoding="async">`
        : '') +
      `<a class="video__play" href="${escapeHtml(videoWatchUrl(ref))}" aria-label="${escapeHtml(play)}" data-video-play>` +
      `<span class="video__icon" aria-hidden="true"></span>` +
      `<span class="video__label">${escapeHtml(labels.play)}</span></a>` +
      `</div>` +
      `<figcaption>` +
      (title ? `<span class="video__title">${escapeHtml(title)}</span> ` : '') +
      `<span class="video__note">${escapeHtml(labels.notice[ref.provider])}</span>` +
      `</figcaption></figure>`
    );
  },
  /** A link on a line of its own, which the importer turns back into a video. */
  markdown(node) {
    const ref = videoOf(node);
    if (!ref) return '';
    const url = videoWatchUrl(ref);
    const title = cleanTitle(attrString(node, 'title'));
    return title ? `[${escapeText(title)}](${markdownUrl(url)})` : `<${url}>`;
  },
};
