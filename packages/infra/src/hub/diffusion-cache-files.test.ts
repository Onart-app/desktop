import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { LOCAL_READ_REV } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeDiffusionCacheFiles } from './diffusion-cache-files.ts';

import type { HubRepoRaw } from '@onart/core';

const HASH = 'ab'.repeat(32);

const REPO: HubRepoRaw = {
  id: 'acme/model',
  author: 'acme',
  likes: 3,
  downloads: 99,
  tags: ['text-to-image'],
  gated: false,
  widget: [],
  siblings: [{ path: 'm.safetensors', bytes: 6_900_000_000, sha256: HASH }],
  sha: 'c'.repeat(40),
};

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'infra-diffusion-cache-'));
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('makeDiffusionCacheFiles', () => {
  it('stores lists, repos and what a header says of its file, and reads them back', async () => {
    const cache = makeDiffusionCacheFiles(dir);
    expect(await cache.list('catalog')).toBeUndefined();
    const header = {
      kind: 'tensors',
      rev: LOCAL_READ_REV,
      shape: 'whole',
      signature: { exact: 'e'.repeat(64), names: 'f'.repeat(64) },
    } as const;

    await cache.putList('catalog', { at: 10, data: [REPO] });
    await cache.putRepo(REPO.id, { at: 11, data: { repo: REPO } });
    await cache.putHeader(HASH, { at: 12, data: header });

    expect(await cache.list('catalog')).toEqual({ at: 10, data: [REPO] });
    expect(await cache.repo(REPO.id)).toEqual({ at: 11, data: { repo: REPO } });
    expect(await cache.header(HASH)).toEqual({ at: 12, data: header });
  });

  it('reads a header made by an older reader as a miss, so the file is read again', async () => {
    const cache = makeDiffusionCacheFiles(dir);
    await cache.putHeader(HASH, { at: 1, data: { kind: 'tensors', rev: LOCAL_READ_REV - 1 } });
    expect(await cache.header(HASH)).toBeUndefined();
  });

  it('never turns a key that is no list key into a file', async () => {
    const cache = makeDiffusionCacheFiles(dir);
    expect(await cache.list('../escape')).toBeUndefined();
    await expect(cache.putList('../escape', { at: 1, data: [] })).rejects.toThrow();
  });
});
