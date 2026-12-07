/**
 * Finds the uploaded images a page uses, from its stored Tiptap JSON: images,
 * and the thumbnails of videos. Used to keep the page_media table current, so
 * the media library can warn before an image that is still in use is deleted,
 * and so an image becomes public once a published page shows it.
 */
import type { DocNode } from './types.js';

/** An uploaded file's address (/media/<name>); group 1 is the file name. */
export const MEDIA_SRC = /^\/media\/([a-f0-9]{24}\.(?:png|jpg|webp|gif))$/;

const IMAGE_ATTR: Record<string, string> = { image: 'src', video: 'thumbnail' };

function collect(node: DocNode, found: Set<string>): void {
  const attr = IMAGE_ATTR[node.type];
  if (attr) {
    const src = node.attrs?.[attr];
    const match = typeof src === 'string' ? MEDIA_SRC.exec(src) : null;
    if (match?.[1]) found.add(match[1]);
  }
  for (const child of node.content ?? []) collect(child, found);
}

/** File names of uploaded images in the given documents (JSON strings or parsed). */
export function mediaFilenames(docs: (string | DocNode | null | undefined)[]): string[] {
  const found = new Set<string>();
  for (const doc of docs) {
    if (!doc) continue;
    try {
      collect(typeof doc === 'string' ? (JSON.parse(doc) as DocNode) : doc, found);
    } catch {
      // A document that isn't JSON uses no images.
    }
  }
  return [...found];
}
