/**
 * `ensureSpace`: the one free-space check of the model, LoRA and LLM downloads, before the first byte. A pure check
 * over a fake disk and temp folders; `model-files-api.test.ts` proves a download call reaches it.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ensureSpace } from './download-space.ts';

import type { DiskProbe } from './download-space.ts';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'download-space-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

const diskWith = (freeBytes: number): DiskProbe => ({
  usage: () => Promise.resolve({ freeBytes, totalBytes: 1e12 }),
});

const FILE = { folder: 'loras', name: 'a.safetensors', bytes: 1000 };

describe('ensureSpace', () => {
  it('refuses with low-disk, naming what is needed and what is free, when the files do not fit', async () => {
    const refusal = await ensureSpace(diskWith(1500), root, [FILE, { ...FILE, name: 'b' }]).catch(
      (error: unknown) => error,
    );

    expect(refusal).toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'low-disk', needBytes: 2000, freeBytes: 1500 },
    });
  });

  it('counts only what is still to come: the .part an earlier try left is not needed again', async () => {
    mkdirSync(join(root, 'loras'));
    writeFileSync(join(root, 'loras', `${FILE.name}.part`), Buffer.alloc(800));

    await expect(ensureSpace(diskWith(200), root, [FILE])).resolves.toBeUndefined();
    await expect(ensureSpace(diskWith(199), root, [FILE])).rejects.toMatchObject({
      details: { needBytes: 200 },
    });
  });

  it('lets a download go when the disk cannot be read', async () => {
    const unreadable: DiskProbe = { usage: () => Promise.reject(new Error('no such drive')) };

    await expect(ensureSpace(unreadable, root, [FILE])).resolves.toBeUndefined();
  });
});
