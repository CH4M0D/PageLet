/**
 * Image files on disk: <mediaDir>/<name> and a thumbnail in
 * <mediaDir>/thumbs/<name without extension>.webp.
 *
 * Names are random (see media.service) and checked against MEDIA_FILENAME
 * before any path is built, so a name can never point outside the folder.
 */
import { mkdirSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

/** 24 hex characters and one of our four extensions. */
export const MEDIA_FILENAME = /^[a-f0-9]{24}\.(png|jpg|webp|gif)$/;

export const thumbnailName = (filename: string): string =>
  `${filename.replace(/\.[a-z]+$/, '')}.webp`;

export interface MediaStorage {
  readonly dir: string;
  readonly thumbsDir: string;
  write(filename: string, data: Buffer, thumbnail: Buffer): Promise<void>;
  remove(filename: string): Promise<void>;
}

function assertName(filename: string): void {
  if (!MEDIA_FILENAME.test(filename)) throw new Error(`Bad media file name: ${filename}`);
}

export function createMediaStorage(dir: string): MediaStorage {
  const thumbsDir = path.join(dir, 'thumbs');
  mkdirSync(thumbsDir, { recursive: true });
  return {
    dir,
    thumbsDir,
    async write(filename, data, thumbnail) {
      assertName(filename);
      // `wx`: never overwrite an existing file, even if two random names collide.
      await writeFile(path.join(dir, filename), data, { flag: 'wx' });
      await writeFile(path.join(thumbsDir, thumbnailName(filename)), thumbnail, { flag: 'wx' });
    },
    async remove(filename) {
      assertName(filename);
      await rm(path.join(dir, filename), { force: true });
      await rm(path.join(thumbsDir, thumbnailName(filename)), { force: true });
    },
  };
}
