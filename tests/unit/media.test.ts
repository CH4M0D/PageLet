import { describe, expect, it } from 'vitest';
import { mediaFilenames } from '../../src/content/media-refs.js';
import { detectImageFormat } from '../../src/modules/media/image-type.js';
import { MEDIA_FILENAME } from '../../src/modules/media/media.storage.js';
import { formatBytes } from '../../src/shared/format.js';

const bytes = (...values: (number | string)[]): Buffer =>
  Buffer.concat(
    values.map((v) => (typeof v === 'string' ? Buffer.from(v, 'latin1') : Buffer.from([v]))),
  );

describe('detectImageFormat', () => {
  it('recognises the four accepted formats by their first bytes', () => {
    expect(detectImageFormat(bytes(0x89, 'PNG\r\n', 0x1a, '\n', 'rest'))).toBe('png');
    expect(detectImageFormat(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('jpeg');
    expect(detectImageFormat(bytes('GIF89a...'))).toBe('gif');
    expect(detectImageFormat(bytes('GIF87a...'))).toBe('gif');
    expect(detectImageFormat(bytes('RIFF', 0, 0, 0, 0, 'WEBPVP8 '))).toBe('webp');
  });

  it('refuses everything else, including SVG and look-alikes', () => {
    for (const data of [
      bytes('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      bytes('<?xml version="1.0"?><svg/>'),
      bytes('%PDF-1.7'),
      bytes('RIFF', 0, 0, 0, 0, 'WAVEfmt '),
      bytes('GIF8'),
      bytes(0x89, 'PNG'),
      Buffer.alloc(0),
    ]) {
      expect(detectImageFormat(data)).toBeUndefined();
    }
  });
});

describe('MEDIA_FILENAME', () => {
  it('accepts only our own random names', () => {
    expect(MEDIA_FILENAME.test('0123456789abcdef01234567.png')).toBe(true);
    for (const name of [
      '../0123456789abcdef01234567.png',
      '0123456789abcdef01234567.svg',
      '0123456789ABCDEF01234567.png',
      'photo.png',
      '0123456789abcdef01234567.png/..',
    ]) {
      expect(MEDIA_FILENAME.test(name), name).toBe(false);
    }
  });
});

describe('mediaFilenames', () => {
  const doc = (src: string) =>
    JSON.stringify({
      type: 'doc',
      content: [{ type: 'details', content: [{ type: 'image', attrs: { src } }] }],
    });

  it('finds uploaded images anywhere in the documents, once each', () => {
    const name = 'aaaaaaaaaaaaaaaaaaaaaaaa.png';
    expect(mediaFilenames([doc(`/media/${name}`), doc(`/media/${name}`), null])).toEqual([name]);
  });

  it('ignores outside images and anything that only looks similar', () => {
    expect(
      mediaFilenames([
        doc('https://example.com/media/aaaaaaaaaaaaaaaaaaaaaaaa.png'),
        doc('/media/../docsite.db'),
        doc('/media/thumbs/aaaaaaaaaaaaaaaaaaaaaaaa.webp'),
        'not json',
      ]),
    ).toEqual([]);
  });
});

describe('formatBytes', () => {
  it('uses the largest sensible unit', () => {
    expect(formatBytes(0, 'en')).toBe('0 bytes');
    expect(formatBytes(1536, 'en')).toBe('1.5 kB');
    expect(formatBytes(10 * 1024 * 1024, 'en')).toBe('10 MB');
  });
});
