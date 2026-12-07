/**
 * "Add an image": a dialog to upload a new image or choose one from the
 * media library. Opened from the "/" menu; dropping or pasting images into
 * the editor uploads them without it (see main.ts).
 */
import {
  imageFiles,
  uploadImage,
  UploadError,
  type UploadedMedia,
} from '../shared/upload-image.js';

interface MediaPage {
  items: UploadedMedia[];
  page: number;
  pages: number;
}

type Label = (key: string) => string;

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text = '',
): HTMLElementTagNameMap[K] => {
  const element = document.createElement(tag);
  element.className = className;
  if (text) element.textContent = text;
  return element;
};

export interface MediaPicker {
  /** Opens the dialog; resolves with the chosen image, or null if closed. */
  choose(): Promise<UploadedMedia | null>;
}

export function createMediaPicker(options: { csrf: string; label: Label }): MediaPicker {
  const { label } = options;
  const dialog = el('dialog', 'media-picker');
  dialog.setAttribute('aria-labelledby', 'media-picker-title');

  const header = el('div', 'media-picker__header');
  const title = el('h2', 'media-picker__title', label('image.title'));
  title.id = 'media-picker-title';
  const close = el('button', 'button button--small', label('image.close'));
  close.type = 'button';
  header.append(title, close);

  const drop = el('div', 'media-picker__drop');
  const fileInput = el('input', 'visually-hidden');
  fileInput.type = 'file';
  fileInput.accept = 'image/png,image/jpeg,image/webp,image/gif';
  fileInput.id = 'media-picker-file';
  fileInput.tabIndex = -1;
  // A real button (a <label> can't take keyboard focus) that opens the file chooser.
  const uploadButton = el('button', 'button button--primary', label('image.upload'));
  uploadButton.type = 'button';
  uploadButton.addEventListener('click', () => {
    fileInput.click();
  });
  const hint = el('p', 'muted', label('image.dropHint'));
  drop.append(fileInput, uploadButton, hint);

  const status = el('p', 'media-picker__status');
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');

  const search = el('input', 'input');
  search.type = 'search';
  search.placeholder = label('image.search');
  search.setAttribute('aria-label', label('image.search'));
  const libraryTitle = el('h3', 'media-picker__subtitle', label('image.library'));
  const grid = el('ul', 'media-picker__grid');
  const more = el('button', 'button button--small', label('image.loadMore'));
  more.type = 'button';
  more.hidden = true;
  const empty = el('p', 'muted');
  empty.hidden = true;

  dialog.append(header, drop, status, libraryTitle, search, grid, empty, more);
  document.body.append(dialog);

  let resolve: ((media: UploadedMedia | null) => void) | undefined;
  let page = 1;
  let request: AbortController | undefined;

  const finish = (media: UploadedMedia | null): void => {
    const done = resolve;
    resolve = undefined;
    if (dialog.open) dialog.close();
    done?.(media);
  };

  const tile = (media: UploadedMedia): HTMLLIElement => {
    const item = el('li', '');
    const button = el('button', 'media-picker__item');
    button.type = 'button';
    button.title = media.originalName;
    button.setAttribute('aria-label', media.alt || media.originalName);
    const img = el('img', '');
    img.src = media.thumbnailUrl;
    img.alt = '';
    img.loading = 'lazy';
    const name = el('span', 'media-picker__name', media.originalName);
    button.append(img, name);
    button.addEventListener('click', () => {
      finish(media);
    });
    item.append(button);
    return item;
  };

  const load = async (reset: boolean): Promise<void> => {
    request?.abort();
    const controller = new AbortController();
    request = controller;
    if (reset) page = 1;
    const q = search.value.trim();
    try {
      const response = await fetch(
        `/admin/api/media?q=${encodeURIComponent(q)}&page=${String(page)}`,
        { headers: { accept: 'application/json' }, signal: controller.signal },
      );
      if (!response.ok) return;
      const data = (await response.json()) as MediaPage;
      if (reset) grid.replaceChildren();
      grid.append(...data.items.map(tile));
      more.hidden = data.page >= data.pages;
      const none = grid.childElementCount === 0;
      empty.hidden = !none;
      empty.textContent = q ? label('image.noMatches').replace('{query}', q) : label('image.empty');
    } catch {
      // Aborted by a newer search.
    }
  };

  const upload = async (files: File[]): Promise<void> => {
    const file = files[0];
    if (!file) return;
    status.textContent = label('image.uploading');
    try {
      const media = await uploadImage(file, options.csrf);
      status.textContent = '';
      finish(media);
    } catch (error) {
      status.textContent =
        error instanceof UploadError && error.message ? error.message : label('image.failed');
    }
  };

  close.addEventListener('click', () => {
    finish(null);
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    finish(null);
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) finish(null);
  });
  fileInput.addEventListener('change', () => {
    void upload([...(fileInput.files ?? [])]);
    fileInput.value = '';
  });
  dialog.addEventListener('dragover', (event) => {
    if (event.dataTransfer?.types.includes('Files')) {
      event.preventDefault();
      drop.classList.add('media-picker__drop--active');
    }
  });
  dialog.addEventListener('dragleave', () => {
    drop.classList.remove('media-picker__drop--active');
  });
  dialog.addEventListener('drop', (event) => {
    event.preventDefault();
    drop.classList.remove('media-picker__drop--active');
    void upload(imageFiles(event.dataTransfer?.files));
  });
  dialog.addEventListener('paste', (event) => {
    const files = imageFiles(event.clipboardData?.files);
    if (files.length === 0) return;
    event.preventDefault();
    void upload(files);
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(() => void load(true), 200);
  });
  more.addEventListener('click', () => {
    page += 1;
    void load(false);
  });

  return {
    choose() {
      finish(null);
      status.textContent = '';
      search.value = '';
      dialog.showModal();
      uploadButton.focus();
      void load(true);
      return new Promise((done) => {
        resolve = done;
      });
    },
  };
}
