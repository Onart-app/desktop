import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeDiskProbe } from './disk-probe.ts';
import { makeFolderMeter } from './folder-meter.ts';

describe('the folder meter', () => {
  let folder: string;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'folder-meter-'));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  it('weighs the plain files under a folder, below its folders too, and follows no link', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'folder-meter-out-'));
    try {
      writeFileSync(join(outside, 'big.bin'), Buffer.alloc(900));
      mkdirSync(join(folder, 'a', 'b'), { recursive: true });
      writeFileSync(join(folder, 'one.bin'), Buffer.alloc(100));
      writeFileSync(join(folder, 'a', 'b', 'two.bin'), Buffer.alloc(23));
      symlinkSync(outside, join(folder, 'linked'), 'junction');

      const bytes = await makeFolderMeter().weigh(folder, new AbortController().signal);

      expect(bytes).toBe(123);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('finds no weight for a folder that is not there, and stops when told to', async () => {
    const probe = makeFolderMeter();
    expect(await probe.weigh(join(folder, 'nope'), new AbortController().signal)).toBeUndefined();

    writeFileSync(join(folder, 'one.bin'), Buffer.alloc(1));
    const stop = new AbortController();
    stop.abort();
    await expect(probe.weigh(folder, stop.signal)).rejects.toThrow();
  });

  it('reads the room of the nearest folder that exists, and nothing when no drive answers', async () => {
    const asked: string[] = [];
    const probe = makeFolderMeter({
      usage: (path) => {
        asked.push(path);
        return path === folder
          ? Promise.resolve({ freeBytes: 77, totalBytes: 100 })
          : Promise.reject(new Error('ENOENT'));
      },
    });

    expect(await probe.freeBytes(join(folder, 'not', 'made', 'yet'))).toBe(77);
    expect(asked.at(-1)).toBe(folder);
    expect(
      await makeFolderMeter({ usage: () => Promise.reject(new Error('gone')) }).freeBytes(folder),
    ).toBeUndefined();
    expect((await makeFolderMeter(makeDiskProbe()).freeBytes(folder)) ?? 0).toBeGreaterThan(0);
  });
});
