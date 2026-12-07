import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeFrameFiles } from './frame-files.ts';
import { loadSharp } from './sharp-resizer.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-crop-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** The RGBA of a picture whose first `border` rows are red, the rest green with a half-transparent middle pixel. */
const marked = async (width: number, height: number, border: number): Promise<Buffer> => {
  const sharp = await loadSharp();
  const raw = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = (y * width + x) * 4;
      const red = y < border || y >= height - border;
      raw.set(red ? [255, 0, 0, 255] : [0, 255, 0, 255], at);
    }
  }
  const mid = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4;
  raw.set([0, 255, 0, 128], mid);
  return sharp(raw, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
};

const pixels = async (bytes: Uint8Array) => {
  const sharp = await loadSharp();
  const { data, info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
  return { data, ...info };
};

describe('makeFrameFiles.cropIn and cropBytes (exact sizes)', () => {
  const files = makeFrameFiles();

  it('cuts the drawn box to the frame: the marked border rows go, the centre and its alpha stay', async () => {
    const source = join(dir, 'drawn.png');
    const target = join(dir, 'frame.png');
    writeFileSync(source, await marked(64, 40, 4));

    await files.cropIn(source, target, { left: 0, top: 4, width: 64, height: 32 });

    const cut = await pixels(readFileSync(target));
    expect(cut).toMatchObject({ width: 64, height: 32, channels: 4 });
    for (let y = 0; y < 32; y += 1) {
      expect([...cut.data.subarray(y * 64 * 4, y * 64 * 4 + 4)].slice(0, 3)).toEqual([0, 255, 0]);
    }
    const mid = (16 * 64 + 32) * 4;
    expect(cut.data[mid + 3]).toBe(128);
    expect(existsSync(source)).toBe(false);
    expect((await files.inspect(target)).hasAlpha).toBe(true);
  });

  it('never replaces: CONFLICT when the target is there, and the source stays', async () => {
    const source = join(dir, 'drawn.png');
    const target = join(dir, 'frame.png');
    writeFileSync(source, await marked(16, 16, 2));
    writeFileSync(target, 'theirs');

    await expect(
      files.cropIn(source, target, { left: 0, top: 0, width: 8, height: 8 }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });

    expect(readFileSync(target, 'utf8')).toBe('theirs');
    expect(existsSync(source)).toBe(true);
  });

  it('refuses a box that is not inside the picture, and says NOT_FOUND for a missing source', async () => {
    const bytes = await marked(16, 16, 2);

    await expect(
      files.cropBytes(bytes, { left: 8, top: 0, width: 16, height: 16 }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    await expect(
      files.cropIn(join(dir, 'gone.png'), join(dir, 'x.png'), {
        left: 0,
        top: 0,
        width: 1,
        height: 1,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('cuts a picture with an EXIF orientation in the pixels it is drawn in (the size `inspect` reports)', async () => {
    const sharp = await loadSharp();
    // stored 40 × 20 with orientation 6 (turned a quarter): drawn 20 × 40, its left half green
    const stored = await sharp(await marked(40, 20, 0))
      .jpeg({ quality: 100 })
      .withMetadata({ orientation: 6 })
      .toBuffer();
    expect(await files.inspectBytes(stored)).toMatchObject({ width: 20, height: 40 });

    const cut = await files.cropBytes(stored, { left: 2, top: 30, width: 10, height: 10 });

    expect(await pixels(cut)).toMatchObject({ width: 10, height: 10 });
  });

  it('cuts a 2048 × 2048 picture and reports how long it took', async () => {
    const bytes = await marked(2048, 2048, 4);
    const started = performance.now();

    const cut = await files.cropBytes(bytes, { left: 0, top: 4, width: 2048, height: 2040 });

    const took = performance.now() - started;
    process.stderr.write(`crop 2048x2048 -> 2048x2040: ${took.toFixed(0)} ms\n`);
    expect(await pixels(cut)).toMatchObject({ width: 2048, height: 2040 });
  });
});
