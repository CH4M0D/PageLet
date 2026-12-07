/**
 * Uploads one image to the media library, for the library page and the
 * editor. The server checks and re-encodes it; its messages (wrong type,
 * too large) come back ready to show.
 */

export interface UploadedMedia {
  id: number;
  filename: string;
  originalName: string;
  url: string;
  thumbnailUrl: string;
  width: number;
  height: number;
  alt: string;
}

export const IMAGE_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

/** An upload the server refused, with its explanation. */
export class UploadError extends Error {}

export async function uploadImage(file: File, csrf: string): Promise<UploadedMedia> {
  const body = new FormData();
  body.append('file', file, file.name || 'pasted-image.png');
  let response: Response;
  try {
    response = await fetch('/admin/api/media', {
      method: 'POST',
      headers: { accept: 'application/json', 'x-csrf-token': csrf },
      body,
      credentials: 'same-origin',
    });
  } catch {
    throw new UploadError('');
  }
  const data = (await response.json().catch(() => null)) as {
    media?: UploadedMedia;
    error?: { message?: string };
  } | null;
  if (response.ok && data?.media) return data.media;
  throw new UploadError(data?.error?.message ?? '');
}

/** Image files among dropped or pasted items (anything else is left to the browser). */
export function imageFiles(list: FileList | null | undefined): File[] {
  return [...(list ?? [])].filter((file) => IMAGE_MIME_TYPES.includes(file.type));
}
