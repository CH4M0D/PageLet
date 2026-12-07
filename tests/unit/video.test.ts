/**
 * Video blocks: which links are accepted, what the page shows (and what it
 * never loads by itself), and the round trip through Markdown.
 */
import { describe, expect, it } from 'vitest';
import { renderLabels } from '../../src/content/labels.js';
import { toMarkdown } from '../../src/content/markdown-export.js';
import { fromMarkdown } from '../../src/content/markdown-import.js';
import { mediaFilenames } from '../../src/content/media-refs.js';
import { renderDocument } from '../../src/content/render.js';
import type { DocNode } from '../../src/content/types.js';
import { parseVideoUrl, videoEmbedUrl, videoWatchUrl } from '../../src/content/video.js';

const ID = 'dQw4w9WgXcQ';
const THUMB = '/media/0123456789abcdef01234567.jpg';

const doc = (...content: DocNode[]): DocNode => ({ type: 'doc', content });
const video = (attrs: Record<string, unknown>): DocNode => ({ type: 'video', attrs });
const render = (node: DocNode) => renderDocument(doc(node), { labels: renderLabels('en') }).html;

describe('video links', () => {
  it.each([
    [`https://www.youtube.com/watch?v=${ID}`, 0],
    [`https://youtube.com/watch?v=${ID}&list=PL123&t=90`, 90],
    [`https://m.youtube.com/watch?v=${ID}`, 0],
    [`https://youtu.be/${ID}?t=1m30s`, 90],
    [`https://www.youtube.com/shorts/${ID}`, 0],
    [`https://www.youtube.com/live/${ID}`, 0],
    [`https://www.youtube.com/embed/${ID}?start=12`, 12],
    [`https://www.youtube-nocookie.com/embed/${ID}`, 0],
    [`youtube.com/watch?v=${ID}`, 0],
  ])('reads the YouTube link %s', (url, start) => {
    expect(parseVideoUrl(url)).toEqual({ provider: 'youtube', id: ID, hash: '', start });
  });

  it.each([
    ['https://vimeo.com/76979871', '', 0],
    ['https://vimeo.com/76979871/8272103f6e', '8272103f6e', 0],
    ['https://vimeo.com/channels/staffpicks/76979871#t=1h2m3s', '', 3723],
    ['https://vimeo.com/groups/shortfilms/videos/76979871', '', 0],
    ['https://player.vimeo.com/video/76979871?h=8272103f6e', '8272103f6e', 0],
  ])('reads the Vimeo link %s', (url, hash, start) => {
    expect(parseVideoUrl(url)).toEqual({ provider: 'vimeo', id: '76979871', hash, start });
  });

  it.each([
    'https://example.com/watch?v=dQw4w9WgXcQ',
    'https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/channel/UC123',
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ"onload="x',
    'javascript:alert(1)//youtube.com/watch?v=dQw4w9WgXcQ',
    'https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://vimeo.com/76979871/not-a-hash!',
    'https://vimeo.com/about',
    'ftp://vimeo.com/76979871',
    '',
  ])('refuses %s', (url) => {
    expect(parseVideoUrl(url)).toBeUndefined();
  });

  it('builds the privacy-friendly player and the watch page', () => {
    const yt = { provider: 'youtube', id: ID, hash: '', start: 90 } as const;
    expect(videoEmbedUrl(yt)).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}?autoplay=1&start=90`,
    );
    expect(videoWatchUrl(yt)).toBe(`https://www.youtube.com/watch?v=${ID}&t=90s`);
    const vimeo = { provider: 'vimeo', id: '76979871', hash: '8272103f6e', start: 0 } as const;
    expect(videoEmbedUrl(vimeo)).toBe(
      'https://player.vimeo.com/video/76979871?h=8272103f6e&dnt=1&autoplay=1',
    );
    expect(videoWatchUrl(vimeo)).toBe('https://vimeo.com/76979871/8272103f6e');
  });
});

describe('the video block on a page', () => {
  it('shows a local thumbnail and a play link, and loads nothing from YouTube', () => {
    const html = render(video({ url: `https://youtu.be/${ID}`, title: 'Intro', thumbnail: THUMB }));
    expect(html).toContain(`<img class="video__thumb" src="${THUMB}" alt=""`);
    expect(html).toContain(`href="https://www.youtube.com/watch?v=${ID}"`);
    expect(html).toContain('aria-label="Play video: Intro"');
    expect(html).toContain(
      `data-video-src="https://www.youtube-nocookie.com/embed/${ID}?autoplay=1"`,
    );
    expect(html).toContain('Plays from YouTube, which may set cookies.');
    // Nothing that a browser would fetch from another site on its own.
    expect(html).not.toMatch(/<(?:iframe|script)|\ssrc="https?:/);
  });

  it('refuses a thumbnail from anywhere but our own media', () => {
    for (const thumbnail of [
      'https://i.ytimg.com/vi/x/hq.jpg',
      '//evil.example/a.png',
      '/admin/x',
    ]) {
      const html = render(video({ url: `https://youtu.be/${ID}`, thumbnail }));
      expect(html).toContain('class="video__play"');
      expect(html).not.toContain('<img');
    }
  });

  it('escapes the title and drops videos it cannot place', () => {
    const html = render(video({ url: `https://youtu.be/${ID}`, title: '<b>"x"</b>' }));
    expect(html).toContain('&lt;b&gt;&quot;x&quot;&lt;/b&gt;');
    expect(html).not.toContain('<b>');
    expect(render(video({ url: 'https://example.com/video.mp4' }))).toBe('');
    expect(render(video({}))).toBe('');
  });

  it('counts the thumbnail as an image the page uses', () => {
    expect(
      mediaFilenames([doc(video({ url: `https://youtu.be/${ID}`, thumbnail: THUMB }))]),
    ).toEqual(['0123456789abcdef01234567.jpg']);
  });
});

describe('videos in Markdown', () => {
  it('exports a link on its own line and imports it back as a video', () => {
    const page = doc(
      video({ url: `https://youtu.be/${ID}`, title: 'Intro [part 1]', thumbnail: THUMB }),
      video({ url: 'https://vimeo.com/76979871/8272103f6e' }),
    );
    const markdown = toMarkdown(page);
    expect(markdown).toContain(`[Intro \\[part 1\\]](https://www.youtube.com/watch?v=${ID})`);
    expect(markdown).toContain('<https://vimeo.com/76979871/8272103f6e>');

    const back = fromMarkdown(markdown).doc.content ?? [];
    expect(back).toEqual([
      video({
        url: `https://www.youtube.com/watch?v=${ID}`,
        title: 'Intro [part 1]',
        thumbnail: '',
      }),
      video({ url: 'https://vimeo.com/76979871/8272103f6e', title: '', thumbnail: '' }),
    ]);
  });

  it('turns a bare video address on its own line into a video, but not one in a sentence', () => {
    const imported = fromMarkdown(
      [`https://youtu.be/${ID}`, '', `Watch [this](https://youtu.be/${ID}) first.`].join('\n'),
    ).doc.content;
    expect(imported?.[0]?.type).toBe('video');
    expect(imported?.[1]?.type).toBe('paragraph');
  });
});
