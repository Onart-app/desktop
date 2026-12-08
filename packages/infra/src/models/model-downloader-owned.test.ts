import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { OWNED_FOLDER_FILE } from '../files/owned-folder.ts';
import { makeModelDownloader } from './model-downloader.ts';

import type { DiskProbe } from '@onart/core';

const CONTENT = randomBytes(5_000);

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'dl-owned-'));
});
afterEach(() => {
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

const roomy: DiskProbe = {
  usage: () => Promise.resolve({ freeBytes: 10 * 1024 ** 3, totalBytes: 20 * 1024 ** 3 }),
};

/** One download of the file into `root`; the server sends `bytes`, which are the right ones unless a test says otherwise. */
const download = (root: string, bytes: Buffer = CONTENT) =>
  makeModelDownloader({
    disk: roomy,
    fetch: () => Promise.resolve(new Response(bytes, { status: 200 })),
    sleep: () => Promise.resolve(),
    maxAttempts: 1,
  }).download({
    source: {
      url: 'https://huggingface.co/o/r/resolve/0123456789abcdef0123456789abcdef01234567/model.gguf',
      bytes: CONTENT.length,
      sha256: createHash('sha256').update(CONTENT).digest('hex'),
      folder: 'llm',
    },
    root,
  });

describe('the models folder a download writes into', () => {
  it('holds the marker when the download made it, and none when it was there', async () => {
    const fresh = join(base, 'models');
    const existing = mkdtempSync(join(base, 'existing-'));
    await download(fresh);
    await download(existing);

    expect(readdirSync(fresh).sort()).toEqual([OWNED_FOLDER_FILE, 'llm']);
    expect(readdirSync(existing)).toEqual(['llm']);
  });

  it('is gone with its marker when the download failed after making it', async () => {
    const fresh = join(base, 'models');

    await expect(download(fresh, Buffer.alloc(CONTENT.length))).rejects.toThrow();

    expect(existsSync(fresh)).toBe(false);
  });
});
