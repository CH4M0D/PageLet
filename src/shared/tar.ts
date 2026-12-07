/**
 * A small tar (ustar) writer and reader, gzipped, for our own backup archives.
 *
 * Why not a general tar library: backups put files from two places (a fresh
 * database snapshot and the data folder) under clean names, and restoring
 * must accept nothing but our own layout. The reader hands every entry's
 * name to the caller, which decides where (if anywhere) it may go, so a
 * crafted archive can't write outside the restore folder.
 *
 * Supported: regular files and directories, names up to 100 bytes, sizes up
 * to 8 GB. Anything else is refused. Archives open with standard tools
 * (`tar -xzf`).
 */
import { once } from 'node:events';
import { createReadStream, createWriteStream, type WriteStream } from 'node:fs';
import { mkdir, open } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { finished, pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';

const BLOCK = 512;
const MAX_SIZE = 8 * 1024 ** 3 - 1;

export class TarError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TarError';
  }
}

export interface TarSource {
  /** Name inside the archive, with forward slashes (e.g. "media/abc.png"). */
  name: string;
  /** File on disk. */
  file: string;
}

const octal = (value: number, digits: number): string => value.toString(8).padStart(digits, '0');

function header(name: string, size: number, mtimeMs: number): Buffer {
  if (Buffer.byteLength(name) > 100) throw new TarError(`name too long for the archive: ${name}`);
  if (size > MAX_SIZE) throw new TarError(`file too large for the archive: ${name}`);
  const block = Buffer.alloc(BLOCK);
  block.write(name, 0, 100, 'utf8');
  block.write(octal(0o644, 7), 100, 'latin1');
  block.write(octal(0, 7), 108, 'latin1');
  block.write(octal(0, 7), 116, 'latin1');
  block.write(octal(size, 11), 124, 'latin1');
  block.write(octal(Math.floor(mtimeMs / 1000), 11), 136, 'latin1');
  block.fill(' ', 148, 156);
  block.write('0', 156, 'latin1');
  block.write('ustar\0', 257, 'latin1');
  block.write('00', 263, 'latin1');
  let sum = 0;
  for (const byte of block) sum += byte;
  block.write(`${octal(sum, 6)}\0 `, 148, 'latin1');
  return block;
}

async function* archiveBlocks(sources: Iterable<TarSource>): AsyncGenerator<Buffer> {
  for (const source of sources) {
    let handle;
    try {
      handle = await open(source.file, 'r');
    } catch (error) {
      // Deleted since it was listed (e.g. an image removed during a backup): leave it out.
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      throw error;
    }
    try {
      const { size, mtimeMs } = await handle.stat();
      yield header(source.name, size, mtimeMs);
      let written = 0;
      if (size > 0) {
        for await (const chunk of handle.createReadStream({
          start: 0,
          end: size - 1,
          autoClose: false,
        })) {
          written += (chunk as Buffer).length;
          yield chunk as Buffer;
        }
      }
      if (written !== size)
        throw new TarError(`${source.name} changed while it was being archived`);
      const pad = (BLOCK - (size % BLOCK)) % BLOCK;
      if (pad) yield Buffer.alloc(pad);
    } finally {
      await handle.close();
    }
  }
  // Two empty blocks end the archive.
  yield Buffer.alloc(BLOCK * 2);
}

/** Writes the files to a new .tar.gz at `destination` (which must not exist yet). */
export async function writeTarGz(destination: string, sources: Iterable<TarSource>): Promise<void> {
  await pipeline(
    Readable.from(archiveBlocks(sources)),
    createGzip({ level: 6 }),
    createWriteStream(destination, { flags: 'wx' }),
  );
}

/** Where an entry's bytes go. */
export interface TarSink {
  write(data: Buffer): Promise<void>;
  close(): Promise<void>;
  /** Called instead of close() when reading stops early with an error. */
  abort(): void;
}

/** The caller's answer for each entry: a sink, or 'skip' to drop it, or 'stop' to end reading. */
export type EntryDecision = TarSink | 'skip' | 'stop';

/** A sink that writes a new file (and its folders). */
export async function fileSink(file: string): Promise<TarSink> {
  await mkdir(path.dirname(file), { recursive: true });
  const stream: WriteStream = createWriteStream(file, { flags: 'wx' });
  return {
    async write(data) {
      if (!stream.write(data)) await once(stream, 'drain');
    },
    async close() {
      stream.end();
      await finished(stream);
    },
    abort() {
      stream.destroy();
    },
  };
}

/** A sink that keeps the bytes in memory (for small files like a manifest). */
export function memorySink(maxBytes: number, onClose: (data: Buffer) => void): TarSink {
  const chunks: Buffer[] = [];
  let size = 0;
  return {
    write(data) {
      size += data.length;
      if (size > maxBytes) return Promise.reject(new TarError('entry is larger than expected'));
      chunks.push(Buffer.from(data));
      return Promise.resolve();
    },
    close() {
      onClose(Buffer.concat(chunks));
      return Promise.resolve();
    },
    abort() {
      chunks.length = 0;
    },
  };
}

function readString(block: Buffer, start: number, length: number): string {
  const field = block.subarray(start, start + length);
  const end = field.indexOf(0);
  return field.subarray(0, end === -1 ? length : end).toString('utf8');
}

function readOctal(block: Buffer, start: number, length: number): number {
  const text = readString(block, start, length).trim();
  if (!/^[0-7]+$/.test(text)) throw new TarError('the archive is damaged (bad number)');
  return parseInt(text, 8);
}

function checksumOk(block: Buffer): boolean {
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 32 : (block[i] ?? 0);
  return readOctal(block, 148, 8) === sum;
}

class Stop extends Error {}

/**
 * Reads a .tar.gz, asking `onEntry` what to do with each file. Directory
 * entries are passed over (folders are made as files need them). Throw from
 * `onEntry` to refuse the archive.
 */
export async function readTarGz(
  source: string,
  onEntry: (name: string, size: number) => EntryDecision | Promise<EntryDecision>,
): Promise<void> {
  let sink: TarSink | null = null;
  let remaining = 0;
  let padding = 0;
  let ended = false;
  let pending: Buffer = Buffer.alloc(0);

  const consume = async (input: AsyncIterable<Buffer>): Promise<void> => {
    for await (const chunk of input) {
      const buffer = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      pending = Buffer.alloc(0);
      let at = 0;
      while (at < buffer.length && !ended) {
        if (remaining > 0) {
          const n = Math.min(remaining, buffer.length - at);
          if (sink) await sink.write(buffer.subarray(at, at + n));
          at += n;
          remaining -= n;
          if (remaining === 0 && sink) {
            const done: TarSink = sink;
            sink = null;
            await done.close();
          }
          continue;
        }
        if (padding > 0) {
          const n = Math.min(padding, buffer.length - at);
          at += n;
          padding -= n;
          continue;
        }
        if (buffer.length - at < BLOCK) {
          pending = buffer.subarray(at);
          break;
        }
        const block = buffer.subarray(at, at + BLOCK);
        at += BLOCK;
        if (block.every((byte) => byte === 0)) {
          ended = true;
          break;
        }
        if (!checksumOk(block)) throw new TarError('the archive is damaged (bad header)');
        const type = String.fromCharCode(block[156] ?? 0);
        const prefix =
          block.subarray(257, 263).toString('latin1') === 'ustar\0'
            ? readString(block, 345, 155)
            : '';
        const name = prefix ? `${prefix}/${readString(block, 0, 100)}` : readString(block, 0, 100);
        const size = readOctal(block, 124, 12);
        if (type === '5') continue;
        if (type !== '0' && type !== '\0')
          throw new TarError(`unexpected entry in the archive: ${name}`);
        const decision = await onEntry(name, size);
        if (decision === 'stop') throw new Stop();
        remaining = size;
        padding = (BLOCK - (size % BLOCK)) % BLOCK;
        sink = decision === 'skip' ? null : decision;
        if (size === 0 && sink) {
          const done: TarSink = sink;
          sink = null;
          await done.close();
        }
      }
      // After the end marker, the rest (zero padding) is read and ignored.
    }
    if (!ended) throw new TarError('the archive is incomplete');
  };

  try {
    await pipeline(createReadStream(source), createGunzip(), consume);
  } catch (error) {
    (sink as TarSink | null)?.abort();
    if (error instanceof Stop) return;
    if (error instanceof TarError) throw error;
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'Z_DATA_ERROR' || code === 'Z_BUF_ERROR') {
      throw new TarError('the archive is damaged or is not a .tar.gz file');
    }
    throw error;
  }
}
