/**
 * Re-encodes every upload with sharp, so what we store and serve is an image
 * we wrote ourselves, never the bytes someone sent:
 *  - the format must match the magic bytes (a PNG named .jpg is fine; a file
 *    that only pretends to be an image is not)
 *  - photos are turned the right way up, then all metadata is dropped,
 *    including EXIF data such as GPS location and camera serial numbers
 *  - images larger than MAX_EDGE on either side are scaled down
 *  - animated GIF and WebP stay animated
 * A small WebP thumbnail is made for the media library grid.
 */
import sharp, { type Metadata } from 'sharp';
import { badRequest } from '../../shared/errors.js';
import { detectImageFormat, IMAGE_TYPES, type ImageFormat, type ImageMime } from './image-type.js';

/** Longest side, in pixels, of a stored image. */
export const MAX_EDGE = 2400;
const THUMB_EDGE = 480;
/** Refuses "decompression bombs": small files that unpack into huge images. */
const MAX_INPUT_PIXELS = 60_000_000;

export interface ProcessedImage {
  data: Buffer;
  thumbnail: Buffer;
  format: ImageFormat;
  mime: ImageMime;
  ext: string;
  width: number;
  height: number;
}

const invalid = () => badRequest('media.errors.notAnImage');

export async function processImage(input: Buffer): Promise<ProcessedImage> {
  const format = detectImageFormat(input);
  if (!format) throw invalid();

  const animated = format === 'gif' || format === 'webp';
  const open = () =>
    sharp(input, { animated, limitInputPixels: MAX_INPUT_PIXELS, failOn: 'error' });

  let meta: Metadata;
  try {
    meta = await open().metadata();
  } catch (error) {
    throw badRequest('media.errors.notAnImage', { cause: error });
  }
  // The decoder must agree with the magic bytes.
  if (meta.format !== format) throw invalid();
  const frames = meta.pages ?? 1;

  let pipeline = open();
  // Auto-orientation only for still images: sharp can't rotate animations.
  if (frames === 1) pipeline = pipeline.rotate();
  pipeline = pipeline.resize({
    width: MAX_EDGE,
    height: MAX_EDGE,
    fit: 'inside',
    withoutEnlargement: true,
  });
  // No .withMetadata()/.keepMetadata(): sharp writes no EXIF, XMP or ICC text.
  if (format === 'png') pipeline = pipeline.png({ compressionLevel: 9, palette: false });
  else if (format === 'jpeg') pipeline = pipeline.jpeg({ quality: 85, mozjpeg: true });
  else if (format === 'webp') pipeline = pipeline.webp({ quality: 85 });
  else pipeline = pipeline.gif();

  let data: Buffer;
  try {
    data = await pipeline.toBuffer();
  } catch (error) {
    throw badRequest('media.errors.notAnImage', { cause: error });
  }
  const out = await sharp(data, { animated }).metadata();
  const width = out.width;
  // For animations, `height` is all frames stacked; one frame is pageHeight.
  const height = out.pageHeight ?? out.height;

  const thumbnail = await sharp(data)
    .resize({ width: THUMB_EDGE, height: THUMB_EDGE, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 75 })
    .toBuffer();

  return {
    data,
    thumbnail,
    format,
    mime: IMAGE_TYPES[format].mime,
    ext: IMAGE_TYPES[format].ext,
    width,
    height,
  };
}
