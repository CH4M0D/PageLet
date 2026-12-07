/**
 * The small tar reader/writer used for backups: round trips, damaged and
 * unusual archives, and compatibility with the system's own `tar`.
 */
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { fileSink, memorySink, readTarGz, TarError, writeTarGz } from '../../src/shared/tar.js';

const dirs: string[] = [];
const tempDir = (): string => {
  const dir = mkdtempSync(path.join(tmpdir(), 'docsite-tar-'));
  dirs.push(dir);
  return dir;
};
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function sampleFiles(dir: string): { name: string; file: string; data: Buffer }[] {
  const files = [
    { name: 'backup.json', data: Buffer.from('{"hello":"world"}') },
    { name: 'empty.txt', data: Buffer.alloc(0) },
    { name: 'exact-block.bin', data: randomBytes(512) },
    { name: 'media/big.bin', data: randomBytes(300_000) },
  ];
  return files.map((f) => {
    const file = path.join(dir, f.name.replace('/', '-'));
    writeFileSync(file, f.data);
    return { ...f, file };
  });
}

describe('tar', () => {
  it('reads back exactly what it wrote', async () => {
    const dir = tempDir();
    const files = sampleFiles(dir);
    const archive = path.join(dir, 'out.tar.gz');
    await writeTarGz(archive, files);

    const out = path.join(dir, 'out');
    const seen: [string, number][] = [];
    await readTarGz(archive, (name, size) => {
      seen.push([name, size]);
      return fileSink(path.join(out, name));
    });
    expect(seen).toEqual(files.map((f) => [f.name, f.data.length]));
    for (const f of files) expect(readFileSync(path.join(out, f.name))).toEqual(f.data);
  });

  it('leaves out files that vanish before they are archived', async () => {
    const dir = tempDir();
    const archive = path.join(dir, 'out.tar.gz');
    await writeTarGz(archive, [{ name: 'gone.txt', file: path.join(dir, 'missing') }]);
    const names: string[] = [];
    await readTarGz(archive, (name) => {
      names.push(name);
      return 'skip';
    });
    expect(names).toEqual([]);
  });

  it('can stop after the first entry', async () => {
    const dir = tempDir();
    const archive = path.join(dir, 'out.tar.gz');
    await writeTarGz(archive, sampleFiles(dir));
    let first = '';
    let calls = 0;
    await readTarGz(archive, () => {
      calls += 1;
      if (calls > 1) return 'stop';
      return memorySink(1000, (data) => {
        first = data.toString();
      });
    });
    expect(first).toBe('{"hello":"world"}');
    expect(calls).toBe(2);
  });

  it('refuses damaged, cut-short and non-gzip files', async () => {
    const dir = tempDir();
    const archive = path.join(dir, 'out.tar.gz');
    await writeTarGz(archive, sampleFiles(dir));
    const bytes = readFileSync(archive);

    const cut = path.join(dir, 'cut.tar.gz');
    writeFileSync(cut, bytes.subarray(0, Math.floor(bytes.length / 2)));
    await expect(readTarGz(cut, () => 'skip')).rejects.toBeInstanceOf(TarError);

    const garbage = path.join(dir, 'garbage.tar.gz');
    writeFileSync(garbage, 'not an archive at all');
    await expect(readTarGz(garbage, () => 'skip')).rejects.toThrow(/damaged|not a .tar.gz/);

    // A valid gzip whose header block has a wrong checksum.
    const header = Buffer.alloc(512);
    header.write('x.txt', 0);
    header.write('00000000000', 124);
    header.write('000777', 148);
    const badSum = path.join(dir, 'bad-sum.tar.gz');
    writeFileSync(badSum, gzipSync(Buffer.concat([header, Buffer.alloc(1024)])));
    await expect(readTarGz(badSum, () => 'skip')).rejects.toThrow(/bad header/);
  });

  it('opens with the system tar, when there is one', async () => {
    const probe = spawnSync('tar', ['--version']);
    if (probe.status !== 0) return;
    const dir = tempDir();
    const files = sampleFiles(dir);
    const archive = path.join(dir, 'out.tar.gz');
    await writeTarGz(archive, files);
    const out = path.join(dir, 'system');
    mkdirSync(out);
    const result = spawnSync('tar', ['-xzf', archive, '-C', out]);
    expect(result.status, result.stderr.toString()).toBe(0);
    for (const f of files) expect(readFileSync(path.join(out, f.name))).toEqual(f.data);
  });
});
