/**
 * Reads files from a multipart request, for routes that accept uploads.
 *
 * Files are read one at a time and each is held in memory only up to
 * `maxBytes`, so an oversized upload is refused as soon as it passes the
 * limit instead of after it has filled the disk or memory.
 *
 * Plain HTML upload forms send their CSRF token as the first field (see
 * session.ts); it is checked here before any file is read.
 */
import { createWriteStream } from 'node:fs';
import { rm, stat } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import type { FastifyRequest } from 'fastify';
import { verifyToken } from './csrf.js';
import { AppError, badRequest } from './errors.js';

export interface UploadedFile {
  data: Buffer;
  filename: string;
}

export interface Uploads {
  files: UploadedFile[];
  fields: Record<string, string>;
}

const hasCode = (error: unknown, code: string): boolean =>
  error instanceof Error && (error as { code?: unknown }).code === code;

export async function readUploads(
  request: FastifyRequest,
  limits: { maxBytes: number; maxFiles: number },
): Promise<Uploads> {
  if (!request.isMultipart()) throw badRequest('errors.badRequest.message');
  const tooLarge = (cause?: unknown) =>
    new AppError('PAYLOAD_TOO_LARGE', 'media.errors.tooLarge', {
      params: { max: Math.round(limits.maxBytes / (1024 * 1024)) },
      cause,
    });

  const fields: Record<string, string> = {};
  const files: UploadedFile[] = [];
  let tokenChecked = !request.csrfPending;
  const checkToken = (): void => {
    if (tokenChecked) return;
    verifyToken(request, fields._csrf, request.csrfToken || undefined);
    tokenChecked = true;
  };

  try {
    const parts = request.parts({
      limits: {
        fileSize: limits.maxBytes,
        files: limits.maxFiles,
        fields: 10,
        fieldSize: 10_000,
        parts: limits.maxFiles + 10,
      },
    });
    for await (const part of parts) {
      if (part.type === 'field') {
        if (typeof part.value === 'string') fields[part.fieldname] = part.value;
        continue;
      }
      checkToken();
      const data = await part.toBuffer();
      // A form submitted without choosing a file sends one empty part.
      if (data.length === 0 && part.filename === '') continue;
      files.push({ data, filename: part.filename });
    }
  } catch (error) {
    if (hasCode(error, 'FST_REQ_FILE_TOO_LARGE')) throw tooLarge(error);
    if (hasCode(error, 'FST_FILES_LIMIT')) {
      throw new AppError('PAYLOAD_TOO_LARGE', 'media.errors.tooMany', {
        params: { max: limits.maxFiles },
        cause: error,
      });
    }
    throw error;
  }
  checkToken();
  return { files, fields };
}

/**
 * Streams the first file of a multipart request to `dest` without holding it
 * in memory, for uploads too large for readUploads (a whole-site import).
 * Returns undefined when no file was chosen. `dest` must not exist; it is
 * removed again if the upload fails.
 */
export async function saveUpload(
  request: FastifyRequest,
  limits: { maxBytes: number },
  dest: string,
): Promise<{ filename: string; size: number } | undefined> {
  if (!request.isMultipart()) throw badRequest('errors.badRequest.message');
  const fields: Record<string, string> = {};
  let tokenChecked = !request.csrfPending;
  const checkToken = (): void => {
    if (tokenChecked) return;
    verifyToken(request, fields._csrf, request.csrfToken || undefined);
    tokenChecked = true;
  };

  let saved: { filename: string; size: number } | undefined;
  try {
    const parts = request.parts({
      limits: { fileSize: limits.maxBytes, files: 1, fields: 10, fieldSize: 10_000, parts: 11 },
    });
    for await (const part of parts) {
      if (part.type === 'field') {
        if (typeof part.value === 'string') fields[part.fieldname] = part.value;
        continue;
      }
      checkToken();
      await pipeline(part.file, createWriteStream(dest, { flags: 'wx' }));
      const size = (await stat(dest)).size;
      if (size === 0 && part.filename === '') await rm(dest, { force: true });
      else saved = { filename: part.filename, size };
    }
    checkToken();
  } catch (error) {
    await rm(dest, { force: true });
    if (hasCode(error, 'FST_REQ_FILE_TOO_LARGE')) {
      throw new AppError('PAYLOAD_TOO_LARGE', 'portability.errors.tooLarge', {
        params: { max: Math.round(limits.maxBytes / (1024 * 1024 * 1024)) },
        cause: error,
      });
    }
    throw error;
  }
  return saved;
}
