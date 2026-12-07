import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeFrameFiles } from './frame-files.ts';
import { makeAnimatedGif, makeSampleImage, REFUSED_HEADERS } from './sample-images.ts';

describe('makeFrameFiles.normalizeBytes', () => {
  const files = makeFrameFiles();

  it.each(['png', 'jpeg', 'webp'] as const)('hands a %s back as it came', async (format) => {
    const bytes = await makeSampleImage({ format });

    expect(await files.normalizeBytes(bytes)).toBe(bytes);
  });

  it.each(['tiff', 'avif', 'gif'] as const)(
    'makes a still %s a PNG the studio then reads',
    async (format) => {
      const bytes = await makeSampleImage({ format, width: 40, height: 30, seed: 3 });

      const made = await files.normalizeBytes(bytes);

      expect(await files.inspectBytes(made)).toMatchObject({
        format: 'png',
        width: 40,
        height: 30,
      });
    },
  );

  it('applies a TIFF’s EXIF orientation to the PNG it makes', async () => {
    const bytes = await makeSampleImage({ format: 'tiff', width: 40, height: 30, orientation: 6 });

    expect(await files.inspectBytes(await files.normalizeBytes(bytes))).toMatchObject({
      width: 30,
      height: 40,
    });
  });

  it('refuses an animated GIF, an SVG and a HEIC as format', async () => {
    for (const bytes of [await makeAnimatedGif(), REFUSED_HEADERS.svg, REFUSED_HEADERS.heic]) {
      await expect(files.normalizeBytes(bytes)).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        details: { reason: 'format' },
      });
    }
  });

  describe('of a file on disk', () => {
    let dir: string;
    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'infra-normalize-'));
    });
    afterEach(() => {
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    });

    it.each(['tiff', 'avif', 'gif'] as const)(
      'makes a still %s file a PNG, and leaves a PNG file to `inspect`',
      async (format) => {
        const file = join(dir, `a.${format}`);
        writeFileSync(file, await makeSampleImage({ format, width: 40, height: 30 }));
        const png = join(dir, 'b.png');
        writeFileSync(png, await makeSampleImage({ format: 'png' }));

        const made = await files.normalizeFile(file);

        expect(made && (await files.inspectBytes(made))).toMatchObject({
          format: 'png',
          width: 40,
          height: 30,
        });
        expect(await files.normalizeFile(png)).toBeUndefined();
      },
    );

    it('refuses an animated GIF file as format and a missing file as NOT_FOUND', async () => {
      const file = join(dir, 'anim.gif');
      writeFileSync(file, await makeAnimatedGif());

      await expect(files.normalizeFile(file)).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        details: { reason: 'format' },
      });
      await expect(files.normalizeFile(join(dir, 'none.tif'))).rejects.toMatchObject({
        code: 'NOT_FOUND',
      });
    });
  });

  it('refuses a TIFF cut short as unreadable', async () => {
    const bytes = await makeSampleImage({ format: 'tiff', width: 200, height: 200 });

    await expect(files.normalizeBytes(bytes.subarray(0, 20))).rejects.toMatchObject({
      details: { reason: 'unreadable' },
    });
  });
});
