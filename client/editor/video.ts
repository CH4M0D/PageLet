/**
 * The video block in the editor. A new block asks for a link; once it has
 * one, it shows the stored thumbnail and an editable title. Nothing is ever
 * loaded from YouTube or Vimeo here: the server fetches the title and
 * thumbnail (POST /admin/api/videos) and keeps the image in the media library.
 *
 * Attributes match the renderer (src/content/blocks/video.ts): url, title,
 * thumbnail. `lookup` is set on a pasted link, so the block fetches its
 * details once it appears; it is cleared straight after.
 */
import { mergeAttributes, Node } from '@tiptap/core';
import { parseVideoUrl, VIDEO_PROVIDERS, videoWatchUrl } from '../../src/content/video.js';

export interface VideoDetails {
  url: string;
  title: string;
  thumbnail: string | null;
}

export interface VideoOptions {
  label: (key: string) => string;
  /** Asks the server for the title and a stored thumbnail; throws an Error with a message to show. */
  lookup: (url: string) => Promise<VideoDetails>;
}

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    video: {
      /** Adds an empty video block, which asks for its link. */
      insertVideo: () => ReturnType;
    };
  }
}

const TITLE_MAX = 200;

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

const stringAttr = (value: unknown): string => (typeof value === 'string' ? value : '');

export const Video = Node.create<VideoOptions>({
  name: 'video',
  group: 'block',
  atom: true,
  draggable: true,
  selectable: true,

  addOptions() {
    return {
      label: (key: string) => key,
      lookup: () => Promise.reject(new Error('')),
    };
  },

  addAttributes() {
    const data = (name: string) => ({
      default: '',
      parseHTML: (el: HTMLElement) => el.getAttribute(`data-${name}`) ?? '',
      renderHTML: (attrs: Record<string, unknown>) => ({
        [`data-${name}`]: stringAttr(attrs[name]),
      }),
    });
    return {
      url: data('url'),
      title: data('title'),
      thumbnail: data('thumbnail'),
      lookup: { default: false, rendered: false },
    };
  },

  parseHTML: () => [{ tag: 'figure[data-video-block]' }],

  renderHTML: ({ HTMLAttributes }) => [
    'figure',
    mergeAttributes(HTMLAttributes, { 'data-video-block': '' }),
  ],

  addCommands() {
    return {
      insertVideo:
        () =>
        ({ commands }) =>
          commands.insertContent({ type: this.name }),
    };
  },

  addNodeView() {
    const { label, lookup } = this.options;
    return ({ node: initial, editor, getPos }) => {
      let node = initial;
      let busy = false;
      // Showing the link box: until a link has been looked up successfully.
      let asking = !parseVideoUrl(stringAttr(node.attrs.url)) || Boolean(node.attrs.lookup);

      const setAttrs = (attrs: Record<string, unknown>): void => {
        const pos = getPos();
        if (typeof pos !== 'number') return;
        editor.view.dispatch(
          editor.view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs }),
        );
      };

      const dom = element('div', 'video-block');
      dom.contentEditable = 'false';
      const message = element('p', 'video-block__message');
      message.setAttribute('role', 'status');
      const say = (text: string, isError = false): void => {
        message.textContent = text;
        message.classList.toggle('video-block__message--error', isError);
        message.hidden = text === '';
      };

      // --- Asking for the link ---
      const ask = element('div', 'video-block__ask');
      const inputId = `video-link-${Math.random().toString(36).slice(2)}`;
      const linkLabel = element('label', 'video-block__label', label('video.linkLabel'));
      linkLabel.htmlFor = inputId;
      const row = element('div', 'video-block__row');
      const linkInput = element('input', 'input');
      linkInput.type = 'url';
      linkInput.id = inputId;
      linkInput.placeholder = label('video.placeholder');
      linkInput.autocomplete = 'off';
      const addButton = element('button', 'button', label('video.add'));
      addButton.type = 'button';
      row.append(linkInput, addButton);
      const hint = element('p', 'video-block__hint', label('video.hint'));
      ask.append(linkLabel, row, hint);

      // --- The video ---
      const shown = element('div', 'video-block__video');
      const frame = element('div', 'video-block__frame');
      const thumb = element('img', 'video-block__thumb');
      thumb.alt = '';
      const play = element('span', 'video-block__play');
      play.setAttribute('aria-hidden', 'true');
      frame.append(thumb, play);
      const titleInput = element('input', 'input video-block__title');
      titleInput.type = 'text';
      titleInput.maxLength = TITLE_MAX;
      titleInput.placeholder = label('video.titlePlaceholder');
      titleInput.setAttribute('aria-label', label('video.titleLabel'));
      const meta = element('p', 'video-block__meta');
      const open = element('a', '');
      open.target = '_blank';
      open.rel = 'noopener noreferrer';
      const refetch = element('button', 'button button--small', label('video.getThumbnail'));
      refetch.type = 'button';
      meta.append(open, refetch);
      shown.append(frame, titleInput, meta);

      dom.append(ask, shown, message);

      const fetchDetails = async (raw: string): Promise<void> => {
        if (busy) return;
        if (!parseVideoUrl(raw)) {
          say(label('video.unsupported'), true);
          return;
        }
        busy = true;
        addButton.disabled = true;
        refetch.disabled = true;
        say(label('video.looking'));
        try {
          const details = await lookup(raw);
          say('');
          asking = false;
          setAttrs({
            url: details.url,
            title: stringAttr(node.attrs.title) || details.title,
            thumbnail: details.thumbnail ?? '',
            lookup: false,
          });
          if (!details.thumbnail) say(label('video.noThumbnail'));
        } catch (error) {
          // Keep the link, so it can be corrected or tried again.
          setAttrs({ lookup: false });
          say(
            error instanceof Error && error.message ? error.message : label('video.failed'),
            true,
          );
        } finally {
          busy = false;
          addButton.disabled = false;
          refetch.disabled = false;
        }
      };

      const show = (): void => {
        const ref = parseVideoUrl(stringAttr(node.attrs.url));
        const thumbnail = stringAttr(node.attrs.thumbnail);
        ask.hidden = !asking;
        shown.hidden = asking;
        if (asking || !ref) {
          // A pasted link that was refused stays in the box, to correct.
          if (document.activeElement !== linkInput && node.attrs.url)
            linkInput.value = stringAttr(node.attrs.url);
          return;
        }
        thumb.hidden = thumbnail === '';
        if (thumbnail && thumb.getAttribute('src') !== thumbnail) thumb.src = thumbnail;
        frame.classList.toggle('video-block__frame--empty', thumbnail === '');
        if (document.activeElement !== titleInput) titleInput.value = stringAttr(node.attrs.title);
        open.href = videoWatchUrl(ref);
        open.textContent = label('video.open').replace('{provider}', VIDEO_PROVIDERS[ref.provider]);
        refetch.hidden = thumbnail !== '';
      };

      addButton.addEventListener('click', () => void fetchDetails(linkInput.value.trim()));
      linkInput.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        addButton.click();
      });
      refetch.addEventListener('click', () => void fetchDetails(stringAttr(node.attrs.url)));
      titleInput.addEventListener('input', () => {
        setAttrs({ title: titleInput.value });
      });
      titleInput.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== 'Escape') return;
        event.preventDefault();
        const pos = getPos();
        if (typeof pos === 'number')
          editor
            .chain()
            .focus(pos + node.nodeSize)
            .run();
      });

      say('');
      show();
      if (node.attrs.lookup) void fetchDetails(stringAttr(node.attrs.url));
      // Just added from the "/" menu: straight to the link box.
      else if (!node.attrs.url && editor.isFocused)
        setTimeout(() => {
          linkInput.focus();
        }, 0);

      return {
        dom,
        update(next) {
          if (next.type !== node.type) return false;
          node = next;
          show();
          return true;
        },
        // The block's own fields and buttons handle their typing and clicks.
        stopEvent: (event) =>
          event.target instanceof HTMLElement &&
          event.target !== dom &&
          event.target.closest('input, button, a') !== null,
        ignoreMutation: () => true,
      };
    };
  },
});
