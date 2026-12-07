import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeLlmCacheFiles } from './llm-cache-files.ts';

import type { GgufHeader } from '@onart/contracts';
import type { LlmRepoRaw } from '@onart/core';

const HASH = 'ab'.repeat(32);

const REPO: LlmRepoRaw = {
  id: 'unsloth/Qwen3.5-4B-GGUF',
  author: 'unsloth',
  likes: 3,
  downloads: 99,
  tags: ['gguf'],
  gated: false,
  widget: [],
  siblings: [{ path: 'Qwen3.5-4B-Q6_K.gguf', bytes: 3_500_000_000, sha256: HASH }],
  sha: 'c'.repeat(40),
  gguf: { architecture: 'qwen35', contextLength: 262_144, totalParams: 4_000_000_000 },
  baseModel: 'Qwen/Qwen3.5-4B',
};

const HEADER: GgufHeader = {
  complete: true,
  facts: { architecture: 'qwen35', blockCount: 32, headCountKv: [4, 4, 0], contextLength: 8192 },
};

const QWEN = [{ t: 'p' as const, children: [{ t: 'text' as const, text: 'Qwen' }] }];

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'infra-llm-cache-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('makeLlmCacheFiles', () => {
  it('stores lists, repos with a README, and headers, and reads them back', async () => {
    const cache = makeLlmCacheFiles(dir);
    expect(await cache.list('catalog')).toBeUndefined();

    await cache.putList('catalog', { at: 10, data: [REPO] });
    await cache.putList('search__0123456789abcdef', { at: 11, data: [] });
    await cache.putRepo(REPO.id, {
      at: 12,
      data: { repo: REPO, readme: { revision: 'c'.repeat(40), doc: QWEN } },
    });
    await cache.putHeader(HASH, { at: 13, data: HEADER });
    await cache.putHeader('cd'.repeat(32), { at: 14, data: { complete: false } });
    await cache.putHeader('ef'.repeat(32), { at: 15, data: { broken: true } });

    expect(await cache.list('catalog')).toEqual({ at: 10, data: [REPO] });
    expect(await cache.list('search__0123456789abcdef')).toEqual({ at: 11, data: [] });
    expect(await cache.repo(REPO.id)).toEqual({
      at: 12,
      data: { repo: REPO, readme: { revision: 'c'.repeat(40), doc: QWEN } },
    });
    expect(await cache.header(HASH)).toEqual({ at: 13, data: HEADER });
    expect((await cache.header('cd'.repeat(32)))?.data).toEqual({ complete: false });
    expect((await cache.header('ef'.repeat(32)))?.data).toEqual({ broken: true });
    expect(await readdir(join(dir, 'lists'))).toEqual([
      'catalog.json',
      'search__0123456789abcdef.json',
    ]);
    expect(await readdir(join(dir, 'repos'))).toEqual(['unsloth__Qwen3.5-4B-GGUF.json']);
    expect(await readdir(join(dir, 'headers'))).toHaveLength(3);
  });

  it('reads a broken, out-of-shape or missing file as a miss', async () => {
    const cache = makeLlmCacheFiles(dir);
    await mkdir(join(dir, 'lists'), { recursive: true });
    await mkdir(join(dir, 'headers'), { recursive: true });
    await writeFile(join(dir, 'lists', 'catalog.json'), '{ not json');
    await writeFile(
      join(dir, 'headers', `${HASH}.json`),
      JSON.stringify({ version: 1, at: 1, data: { complete: 'yes' } }),
    );

    expect(await cache.list('catalog')).toBeUndefined();
    expect(await cache.header(HASH)).toBeUndefined();
    expect(await cache.repo('nobody/nothing')).toBeUndefined();
  });

  it.each(['', 'catalog/../x', 'search__XYZ', 'other', '../catalog'])(
    'never turns the list key %j into a file name',
    async (key) => {
      const cache = makeLlmCacheFiles(dir);

      expect(await cache.list(key)).toBeUndefined();
      await expect(cache.putList(key, { at: 1, data: [] })).rejects.toThrow('cache key');
    },
  );

  it('refuses a repo id with a dot segment and a header key that is no sha256', async () => {
    const cache = makeLlmCacheFiles(dir);

    expect(await cache.repo('a/..')).toBeUndefined();
    await expect(cache.putRepo('a/.hidden', { at: 1, data: { repo: REPO } })).rejects.toThrow();
    expect(await cache.header('../../x')).toBeUndefined();
    await expect(cache.putHeader('short', { at: 1, data: { broken: true } })).rejects.toThrow();
  });
});
