import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeDiskWalker } from './disk-walker.ts';

describe('the disk walker', () => {
  let root: string;
  const live = new AbortController().signal;
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'disk-walker-'));
    mkdirSync(join(root, 'models', 'loras'), { recursive: true });
    mkdirSync(join(root, 'models', '_trash'), { recursive: true });
    writeFileSync(join(root, 'models', 'one.bin'), Buffer.alloc(100));
    writeFileSync(join(root, 'models', 'loras', 'two.bin'), Buffer.alloc(23));
    writeFileSync(join(root, 'models', '_trash', 'three.bin'), Buffer.alloc(7));
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('counts the bytes and the files below a folder, leaves out the folders it is told to, follows no link and finds no figure for a folder that is not there', async () => {
    const outside = mkdtempSync(join(tmpdir(), 'disk-walker-out-'));
    try {
      writeFileSync(join(outside, 'big.bin'), Buffer.alloc(900));
      symlinkSync(outside, join(root, 'models', 'linked'), 'junction');
      const walker = makeDiskWalker();
      const options = { signal: live, budgetMs: 60_000 };

      expect(await walker.walk(join(root, 'models'), options)).toEqual({
        bytes: 130,
        files: 3,
        complete: true,
      });
      expect(
        await walker.walk(join(root, 'models'), {
          ...options,
          skip: [join(root, 'MODELS', '_trash')],
        }),
      ).toEqual({ bytes: 123, files: 2, complete: true });
      expect(await walker.walk(join(root, 'nope'), options)).toBeUndefined();
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('cuts a walk at its time bound and answers what it had counted, marked not complete', async () => {
    let ticks = 0;
    const walker = makeDiskWalker({
      now: () => {
        ticks += 1;
        return ticks;
      },
    });

    const cut = await walker.walk(join(root, 'models'), { signal: live, budgetMs: 4 });

    expect(cut).toMatchObject({ complete: false });
    expect(cut?.bytes).toBeGreaterThan(0);
    expect(cut?.bytes).toBeLessThan(130);
  });

  it('gives up on a folder that never answers, with what it had', async () => {
    const walker = makeDiskWalker({
      fs: { readdir: () => new Promise(() => undefined), size: () => Promise.resolve(1) },
      backstop: () => ({ late: Promise.resolve(), cancel: () => undefined }),
    });

    expect(await walker.walk('E:\\gone', { signal: live, budgetMs: 1 })).toEqual({
      bytes: 0,
      files: 0,
      complete: false,
    });
  });
});
