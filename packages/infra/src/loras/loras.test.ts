import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeFolderOpener } from './folder-opener.ts';
import { makeLoraFiles } from './lora-files.ts';
import { makeLoraHashFile } from './lora-hash-file.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-loras-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** The bytes of a safetensors file: u64 LE length, the JSON header, then some tensor data. */
const safetensors = (header: unknown, data = 'DATA'): Buffer => {
  const json = Buffer.from(JSON.stringify(header));
  const length = Buffer.alloc(8);
  length.writeBigUInt64LE(BigInt(json.length));
  return Buffer.concat([length, json, Buffer.from(data)]);
};

const put = (path: string, content: Buffer | string): string => {
  const full = join(dir, path);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, content);
  return full;
};

const HEADER = {
  __metadata__: { trigger_word: 'ink' },
  'transformer_blocks.0.attn.to_q.lora_A.weight': {
    dtype: 'F32',
    shape: [32, 4096],
    data_offsets: [0, 4],
  },
};

describe('makeLoraFiles', () => {
  it('lists .safetensors files under every folder, subfolders too, in folder order', async () => {
    const a = put('a/one.safetensors', safetensors(HEADER));
    put('a/notes.txt', 'x');
    put('a/style/Two.SAFETENSORS', safetensors(HEADER));
    put('a/style/deep/three.safetensors', safetensors(HEADER));
    const b = put('b/four.safetensors', safetensors(HEADER));

    const files = await makeLoraFiles().scan([
      join(dir, 'a'),
      join(dir, 'missing'),
      join(dir, 'b'),
    ]);

    expect(files.map((file) => [file.name, file.folder])).toEqual(
      expect.arrayContaining([
        ['one.safetensors', 0],
        ['style\\Two.SAFETENSORS', 0],
        ['style\\deep\\three.safetensors', 0],
        ['four.safetensors', 2],
      ]),
    );
    expect(files).toHaveLength(4);
    const one = files.find((file) => file.name === 'one.safetensors');
    expect(one).toMatchObject({ path: a, sizeBytes: safetensors(HEADER).length });
    expect(files.find((file) => file.path === b)?.mtimeMs).toBeGreaterThan(0);
  });

  it('reads the header JSON and nothing else', async () => {
    const path = put('a.safetensors', safetensors(HEADER));

    expect(await makeLoraFiles().readHeader(path)).toEqual(HEADER);
  });

  it.each([
    ['a file shorter than the prefix', Buffer.from('abc')],
    ['a length beyond the file', Buffer.from([255, 0, 0, 0, 0, 0, 0, 0, 1, 2])],
    ['a zero length', Buffer.alloc(16)],
    [
      'a header that is not JSON',
      Buffer.concat([Buffer.from([4, 0, 0, 0, 0, 0, 0, 0]), Buffer.from('nope')]),
    ],
    ['a text file', Buffer.from('this is plainly not a model file at all')],
  ])('refuses %s with INVALID_INPUT', async (_name, bytes) => {
    const path = put('bad.safetensors', bytes);

    await expect(makeLoraFiles().readHeader(path)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      message: expect.stringContaining('Not a safetensors file') as string,
    });
  });

  it('hashes the whole file with sha256', async () => {
    const bytes = safetensors(HEADER, 'x'.repeat(10_000));
    const path = put('a.safetensors', bytes);

    expect(await makeLoraFiles().hash(path)).toBe(createHash('sha256').update(bytes).digest('hex'));
  });
});

describe('makeLoraHashFile', () => {
  const record = { sizeBytes: 5, mtimeMs: 7, sha256: 'a'.repeat(64) };

  it('saves and loads records, leaving no temp file', async () => {
    const cache = makeLoraHashFile(join(dir, 'cache', 'loras.json'));

    expect(await cache.load()).toEqual({});
    await cache.save({ 'c:\\x.safetensors': record });

    expect(await cache.load()).toEqual({ 'c:\\x.safetensors': record });
    expect(readdirSync(join(dir, 'cache'))).toEqual(['loras.json']);
  });

  it.each([
    ['not json'],
    [JSON.stringify({ version: 2, files: {} })],
    [JSON.stringify({ version: 1, files: { a: { sha256: 'x' } } })],
  ])('treats a damaged file (%s) as an empty cache', async (text) => {
    const file = put('loras.json', text);

    expect(await makeLoraHashFile(file).load()).toEqual({});
  });
});

describe('makeFolderOpener', () => {
  it('launches Explorer with the folder as one argument', async () => {
    const calls: [string, readonly string[]][] = [];
    const folder = join(dir, 'with space');
    mkdirSync(folder);

    await makeFolderOpener((command, args) => calls.push([command, args])).open(folder);

    expect(calls).toHaveLength(1);
    expect(calls[0]?.[0]).toMatch(/explorer\.exe$/i);
    expect(calls[0]?.[1]).toEqual([folder]);
  });

  it('refuses a folder that does not exist and opens nothing', async () => {
    const calls: string[] = [];
    const opener = makeFolderOpener((command) => calls.push(command));

    await expect(opener.open(join(dir, 'nope'))).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(opener.open(put('a-file.txt', 'x'))).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(calls).toEqual([]);
  });
});
