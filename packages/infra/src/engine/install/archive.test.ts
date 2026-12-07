import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { archiveCeiling, downloadArchive, unpackCommand } from './archive.ts';
import { FAKE_COMFY, padded, paxRecord, tarHeader } from './fake-archive.ts';
import { asideHomeOf } from './layout.ts';

import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

let folder: string;
let server: Server | undefined;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'engine-archive-'));
});
afterEach(async () => {
  await new Promise<void>((resolve) => {
    if (server === undefined) resolve();
    else
      server.close(() => {
        resolve();
      });
  });
  server = undefined;
  rmSync(folder, { recursive: true, force: true });
});

/** A fake archive server on port 0 answering `status` with the fake ComfyUI archive; its URL. */
const serve = async (status: number): Promise<string> => {
  const created = createServer((_request, response) => {
    response.statusCode = status;
    response.end(status === 200 ? FAKE_COMFY.archive : 'no');
  });
  server = created;
  await new Promise<void>((resolve) => created.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${String((created.address() as AddressInfo).port)}/archive.tar.gz`;
};

const source = (url: string) => ({
  repo: 'a/b',
  commit: FAKE_COMFY.commit,
  url,
  sha256: '0'.repeat(64),
  size: 1,
});

describe('downloadArchive', () => {
  it('saves the archive and reports its size and sha256', async () => {
    const url = await serve(200);
    const file = join(folder, 'archive.tar.gz');

    const got = await downloadArchive(fetch, source(url), file);

    expect(got).toEqual({
      sha256: createHash('sha256').update(FAKE_COMFY.archive).digest('hex'),
      size: FAKE_COMFY.archive.length,
    });
    expect(readFileSync(file).equals(FAKE_COMFY.archive)).toBe(true);
  });

  it('reads a server that says no as refused, and one that is gone as offline', async () => {
    const refused = await serve(404);
    await expect(
      downloadArchive(fetch, source(refused), join(folder, 'a.tar.gz')),
    ).rejects.toMatchObject({ code: 'ENGINE_SUPPLY', details: { supply: 'refused' } });

    await new Promise<void>((resolve) =>
      server?.close(() => {
        resolve();
      }),
    );
    await expect(
      downloadArchive(fetch, source(refused), join(folder, 'b.tar.gz')),
    ).rejects.toMatchObject({ code: 'ENGINE_SUPPLY', details: { supply: 'offline' } });
  });
});

describe('the folder an update builds in', () => {
  it('is named by the tag and the lock, beside the home in use, and never is that home', () => {
    const lock = 'abcdef0123456789'.repeat(4);
    const inUse = 'E:\\engines\\comfy-v0.44.2';

    const none = (): boolean => false;

    expect(asideHomeOf(inUse, 'v0.44.2', lock, none)).toBe('E:\\engines\\comfy-v0.44.2-abcdef01');
    // a pack moved and nothing else: the name is the home in use, so the next number is taken
    expect(asideHomeOf('E:\\engines\\comfy-v0.44.2-abcdef01', 'v0.44.2', lock, none)).toBe(
      'E:\\engines\\comfy-v0.44.2-abcdef01-2',
    );
  });

  it('takes the next free number when the name is a folder of the disk', () => {
    const lock = 'abcdef0123456789'.repeat(4);
    const there = new Set(
      ['comfy-v0.44.2-abcdef01', 'comfy-v0.44.2-abcdef01-2'].map((n) => join(folder, n)),
    );

    expect(asideHomeOf(join(folder, 'comfy'), 'v0.44.2', lock, (path) => there.has(path))).toBe(
      join(folder, 'comfy-v0.44.2-abcdef01-3'),
    );

    // by default the disk answers
    mkdirSync(join(folder, 'comfy-v0.44.2-abcdef01'));
    expect(asideHomeOf(join(folder, 'comfy'), 'v0.44.2', lock)).toBe(
      join(folder, 'comfy-v0.44.2-abcdef01-2'),
    );
  });
});

/** A `.tar.gz` of raw blocks after GitHub's global header, closed by the end blocks; its path. */
const rawArchive = (name: string, ...parts: Buffer[]): string => {
  const global = paxRecord('comment=0123456789abcdef');
  const file = join(folder, `${name}.tar.gz`);
  writeFileSync(
    file,
    gzipSync(
      Buffer.concat([
        tarHeader('pax_global_header', global.length, 'g'),
        padded(global),
        ...parts,
        Buffer.alloc(1024),
      ]),
    ),
  );
  return file;
};

/** A pax extended header with `record`, as its two parts. */
const paxHeader = (record: string): Buffer[] => {
  const body = paxRecord(record);
  return [tarHeader('PaxHeader', body.length, 'x'), padded(body)];
};

/** `block` with its checksum written again, after a field of it was changed. */
const resummed = (block: Buffer): Buffer => {
  block.fill(0x20, 148, 156);
  const sum = block.reduce((total, byte) => total + byte, 0);
  block.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  return block;
};

describe('the unpack reads every entry as tar.exe will, or refuses the archive', () => {
  const refusal = { code: 'ENGINE_SUPPLY', details: { supply: 'unpack' } };
  const into = (): string => join(folder, 'tree');
  const hidden = Buffer.concat([
    tarHeader('top/../../escaped.txt', 6, '0'),
    padded(Buffer.from('pwned\n')),
  ]);

  it('refuses a pax size: tar.exe would read the blocks it hides as entries', async () => {
    const archive = rawArchive(
      'pax-size',
      ...paxHeader('size=0'),
      tarHeader('top/innocent.txt', hidden.length, '0'),
      hidden,
    );
    await expect(unpackCommand(archive, into(), source('x'))).rejects.toMatchObject(refusal);
  });

  it('refuses a base-256 size, a wrong checksum and an entry named twice', async () => {
    const big = tarHeader('top/big.txt', 0, '0');
    big.fill(0, 124, 136);
    big[124] = 0x80;
    big.writeUInt32BE(hidden.length, 132);
    const broken = tarHeader('top/a.txt', 0, '0');
    broken.write('b', 4);
    const named = paxRecord('path=top/b.txt');
    const twice = [
      tarHeader('././@LongLink', 9, 'L'),
      padded(Buffer.from('top/a.txt')),
      tarHeader('PaxHeader', named.length, 'x'),
      padded(named),
      tarHeader('top/c.txt', 0, '0'),
    ];
    for (const [name, parts] of [
      ['base-256', [resummed(big), hidden]],
      ['checksum', [broken]],
      ['twice', twice],
    ] as const) {
      await expect(
        unpackCommand(rawArchive(name, ...parts), into(), source('x')),
      ).rejects.toMatchObject(refusal);
    }
  });

  it('refuses before unpacking a file the list does not hold or holds at another size', async () => {
    const list = {
      commit: FAKE_COMFY.commit,
      files: [{ path: 'a.txt', size: 3, sha256: '0'.repeat(64) }],
    };
    const extra = rawArchive('extra', tarHeader('top/b.txt', 0, '0'));
    const bigger = rawArchive(
      'bigger',
      tarHeader('top/a.txt', 4, '0'),
      padded(Buffer.from('abcd')),
    );
    const fits = rawArchive(
      'fits',
      tarHeader('top/', 0, '5'),
      tarHeader('top/a.txt', 3, '0'),
      padded(Buffer.from('abc')),
    );

    await expect(unpackCommand(extra, into(), source('x'), list)).rejects.toMatchObject({
      details: { supply: 'hash' },
    });
    await expect(unpackCommand(bigger, into(), source('x'), list)).rejects.toMatchObject({
      details: { supply: 'hash' },
    });
    await expect(unpackCommand(fits, into(), source('x'), list)).resolves.toMatchObject({
      args: expect.not.arrayContaining(['-P']) as unknown,
    });
  });

  it('stops a download that runs past the ceiling of its pinned size', async () => {
    const url = await serve(200);
    const small = { ...source(url), size: 1 };
    await expect(
      downloadArchive(fetch, small, join(folder, 'c.tar.gz'), { maxBytes: 10 }),
    ).rejects.toMatchObject({ code: 'ENGINE_SUPPLY', details: { supply: 'refused' } });
    expect(archiveCeiling(small)).toBeGreaterThan(FAKE_COMFY.archive.length);
  });
});
