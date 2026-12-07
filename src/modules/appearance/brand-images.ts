/**
 * The site's logo and favicon: re-encoded with sharp (like every upload, so
 * we only ever serve images we wrote ourselves), stored as PNG under
 * <dataDir>/brand/ with random names, and served at /media/brand/<name>.
 *
 * PNG keeps transparency. Animated images keep only their first frame.
 */
import { randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp, { type OutputInfo, type Sharp } from 'sharp';
import { badRequest } from '../../shared/errors.js';
import { detectImageFormat } from '../media/image-type.js';
import type { StoredImage } from './appearance.settings.js';

/** logo-<16 hex>.png, favicon-32-<16 hex>.png, favicon-180-<16 hex>.png */
export const BRAND_FILENAME = /^(logo|favicon-32|favicon-180)-[a-f0-9]{16}\.png$/;

/** The logo is shown 28–40 px tall; twice that keeps it sharp on high-density screens. */
const LOGO_MAX_HEIGHT = 96;
const LOGO_MAX_WIDTH = 480;
const MAX_INPUT_PIXELS = 40_000_000;

export interface BrandImages {
  readonly dir: string;
  saveLogo(input: Buffer): Promise<StoredImage>;
  saveFavicon(input: Buffer): Promise<{ small: string; large: string }>;
  remove(...files: string[]): Promise<void>;
}

const newName = (prefix: string): string => `${prefix}-${randomBytes(8).toString('hex')}.png`;

function open(input: Buffer) {
  if (!detectImageFormat(input)) throw badRequest('appearance.errors.notAnImage');
  return sharp(input, { limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' }).rotate();
}

async function encode(pipeline: Sharp): Promise<{ data: Buffer; info: OutputInfo }> {
  try {
    return await pipeline.png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true });
  } catch (error) {
    throw badRequest('appearance.errors.notAnImage', { cause: error });
  }
}

export function createBrandImages(dir: string): BrandImages {
  mkdirSync(dir, { recursive: true });
  const write = async (name: string, data: Buffer) => {
    await writeFile(path.join(dir, name), data, { flag: 'wx' });
  };

  return {
    dir,

    async saveLogo(input) {
      const { data, info } = await encode(
        open(input).resize({
          width: LOGO_MAX_WIDTH,
          height: LOGO_MAX_HEIGHT,
          fit: 'inside',
          withoutEnlargement: true,
        }),
      );
      const file = newName('logo');
      await write(file, data);
      return { file, width: info.width, height: info.height };
    },

    async saveFavicon(input) {
      // Square, with the whole image visible on a transparent background.
      const square = (size: number) =>
        encode(
          open(input).resize({
            width: size,
            height: size,
            fit: 'contain',
            background: { r: 0, g: 0, b: 0, alpha: 0 },
          }),
        );
      const [small, large] = await Promise.all([square(32), square(180)]);
      const names = { small: newName('favicon-32'), large: newName('favicon-180') };
      await write(names.small, small.data);
      await write(names.large, large.data);
      return names;
    },

    async remove(...files) {
      for (const file of files) {
        if (BRAND_FILENAME.test(file)) await rm(path.join(dir, file), { force: true });
      }
    },
  };
}
