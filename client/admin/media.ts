/**
 * The media library page. Without this script the upload form posts the
 * chosen files and the page reloads. With it:
 *  - files upload one by one with a line of progress each, so one bad file
 *    doesn't stop the rest
 *  - images can be dropped anywhere on the page or pasted
 *  - "Copy link" copies an image's address
 */
import { imageFiles, uploadImage, UploadError } from '../shared/upload-image.js';

const form = document.querySelector<HTMLFormElement>('[data-media-upload]');
if (form) initUploads(form);
initCopyButtons();

function initUploads(form: HTMLFormElement): void {
  const csrf = form.dataset.csrf ?? '';
  const input = form.querySelector<HTMLInputElement>('input[type="file"]');
  const status = form.querySelector<HTMLElement>('[data-upload-status]');
  const labels = {
    uploading: form.dataset.labelUploading ?? 'Uploading {name}…',
    done: form.dataset.labelDone ?? 'Uploaded {name}',
    failed: form.dataset.labelFailed ?? '{name}: {message}',
    error: form.dataset.labelError ?? 'Upload failed',
  };
  const fill = (text: string, values: Record<string, string>): string =>
    text.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);

  let busy = false;
  const uploadAll = async (files: File[]): Promise<void> => {
    if (files.length === 0 || busy || !status) return;
    busy = true;
    form.setAttribute('aria-busy', 'true');
    let uploaded = 0;
    for (const file of files) {
      const line = document.createElement('li');
      line.textContent = fill(labels.uploading, { name: file.name });
      status.append(line);
      try {
        await uploadImage(file, csrf);
        line.textContent = fill(labels.done, { name: file.name });
        line.className = 'media-upload__done';
        uploaded += 1;
      } catch (error) {
        const message =
          error instanceof UploadError && error.message ? error.message : labels.error;
        line.textContent = fill(labels.failed, { name: file.name, message });
        line.className = 'media-upload__failed';
      }
    }
    busy = false;
    form.removeAttribute('aria-busy');
    if (input) input.value = '';
    // Show the new images. Failures stay listed until the reader moves on.
    if (uploaded > 0 && status.querySelector('.media-upload__failed') === null) {
      window.location.assign('/admin/media');
    } else if (uploaded > 0) {
      const reload = document.createElement('li');
      const link = document.createElement('a');
      link.href = '/admin/media';
      link.textContent = form.dataset.labelShow ?? 'Show uploaded images';
      reload.append(link);
      status.append(reload);
    }
  };

  form.addEventListener('submit', (event) => {
    const files = [...(input?.files ?? [])];
    if (files.length === 0) return; // Let the server explain.
    event.preventDefault();
    void uploadAll(files);
  });

  // Drop anywhere on the page.
  document.addEventListener('dragover', (event) => {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    form.classList.add('media-upload--drop');
  });
  document.addEventListener('dragleave', (event) => {
    if (event.relatedTarget === null) form.classList.remove('media-upload--drop');
  });
  document.addEventListener('drop', (event) => {
    form.classList.remove('media-upload--drop');
    const files = imageFiles(event.dataTransfer?.files);
    if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
    void uploadAll(files);
  });

  // Paste a screenshot, unless typing in a field.
  document.addEventListener('paste', (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement && target.type !== 'file') return;
    if (target instanceof HTMLTextAreaElement) return;
    const files = imageFiles(event.clipboardData?.files);
    if (files.length === 0) return;
    event.preventDefault();
    void uploadAll(files);
  });
}

function initCopyButtons(): void {
  const toast = document.querySelector<HTMLElement>('[data-media-toast]');
  for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy-url]')) {
    button.hidden = false;
    button.addEventListener('click', () => {
      const url = new URL(button.dataset.copyUrl ?? '', window.location.origin).href;
      navigator.clipboard.writeText(url).then(
        () => {
          const idle = button.textContent;
          const copied = toast?.dataset.copied ?? 'Copied';
          button.textContent = copied;
          if (toast) toast.textContent = copied;
          setTimeout(() => {
            button.textContent = idle;
          }, 1500);
        },
        () => undefined,
      );
    });
  }
}
