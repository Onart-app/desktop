import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { unpackCommand } from './archive.ts';
import { FAKE_COMFY, padded, paxRecord, tarHeader } from './fake-archive.ts';
import { asideHomeOf } from './layout.ts';

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'engine-archive-'));
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

const source = (url: string) => ({
  repo: 'a/b',
  commit: FAKE_COMFY.commit,
  url,
  sha256: '0'.repeat(64),
  size: 1,
});

describe('the folder an update builds in', () => {
  it('is named by the tag and the lock, in the engines folder, and never is the home in use', () => {
    const pin = { tag: 'v0.44.2', lock: 'abcdef0123456789'.repeat(4) };
    const inUse = 'E:\\engines\\comfy-v0.44.2';

    const none = (): boolean => false;

    expect(asideHomeOf('E:\\engines', inUse, pin, none)).toBe(
      'E:\\engines\\comfy-v0.44.2-abcdef01',
    );
    // a pack moved and nothing else: the name is the home in use, so the next number is taken
    const moved = 'E:\\engines\\comfy-v0.44.2-abcdef01';
    expect(asideHomeOf('E:\\engines', moved, pin, none)).toBe(
      'E:\\engines\\comfy-v0.44.2-abcdef01-2',
    );
  });

  it('takes the next free number when the name is a folder of the disk', () => {
    const pin = { tag: 'v0.44.2', lock: 'abcdef0123456789'.repeat(4) };
    const there = new Set(
      ['comfy-v0.44.2-abcdef01', 'comfy-v0.44.2-abcdef01-2'].map((n) => join(folder, n)),
    );

    const home = join(folder, 'comfy');
    expect(asideHomeOf(folder, home, pin, (path) => there.has(path))).toBe(
      join(folder, 'comfy-v0.44.2-abcdef01-3'),
    );

    // by default the disk answers
    mkdirSync(join(folder, 'comfy-v0.44.2-abcdef01'));
    expect(asideHomeOf(folder, home, pin)).toBe(join(folder, 'comfy-v0.44.2-abcdef01-2'));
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
});
