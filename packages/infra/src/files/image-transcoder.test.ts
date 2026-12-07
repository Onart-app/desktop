import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { encodePng } from '../stub/png.ts';
import { makeSampleImage } from './sample-images.ts';
import { makeImageTranscoder } from './image-transcoder.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-transcoder-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A 40x30 PNG whose alpha is 0 (transparent) or 255. */
const writePng = (name: string, alpha: number): string => {
  const rgba = new Uint8Array(40 * 30 * 4);
  for (let i = 0; i < 40 * 30; i += 1) {
    rgba.set([200, 30, 30, alpha], i * 4);
  }
  const path = join(dir, name);
  writeFileSync(path, encodePng(40, 30, rgba));
  return path;
};

describe('makeImageTranscoder', () => {
  it('reads a file as it is', async () => {
    const source = writePng('a.png', 255);

    const bytes = await makeImageTranscoder().read(source);

    expect(new TextDecoder('latin1').decode(bytes.subarray(1, 4))).toBe('PNG');
  });

  it('encodes a JPEG of the same size, transparent pixels flattened onto white', async () => {
    const source = writePng('clear.png', 0);

    const bytes = await makeImageTranscoder().transcode({ source, format: 'jpeg' });

    const meta = await sharp(bytes).metadata();
    expect(meta).toMatchObject({ format: 'jpeg', width: 40, height: 30 });
    const { data } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true });
    expect([...data.subarray(0, 3)].every((v) => v > 250)).toBe(true);
  });

  it('encodes a WebP of the same size', async () => {
    const source = writePng('a.png', 255);

    const bytes = await makeImageTranscoder().transcode({ source, format: 'webp' });

    expect(await sharp(bytes).metadata()).toMatchObject({ format: 'webp', width: 40, height: 30 });
  });

  it('takes the picture as bytes, fitted inside longSide without enlarging: a session frame’s preview', async () => {
    const bytes = await makeImageTranscoder().read(writePng('a.png', 255));
    const transcoder = makeImageTranscoder();

    const small = await transcoder.transcode({ source: bytes, format: 'webp', longSide: 20 });
    const kept = await transcoder.transcode({ source: bytes, format: 'webp', longSide: 400 });

    expect(await sharp(small).metadata()).toMatchObject({ format: 'webp', width: 20, height: 15 });
    expect(await sharp(kept).metadata()).toMatchObject({ width: 40, height: 30 });
  });

  it.each(['jpeg', 'webp'] as const)(
    'says NOT_FOUND with the path for a missing file (%s)',
    async (format) => {
      const source = join(dir, 'gone.png');

      await expect(makeImageTranscoder().transcode({ source, format })).rejects.toMatchObject({
        code: 'NOT_FOUND',
        details: { path: source },
      });
      await expect(makeImageTranscoder().read(source)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    },
  );

  it('says INTERNAL for bytes sharp cannot decode', async () => {
    const source = join(dir, 'junk.png');
    writeFileSync(source, 'not an image');

    await expect(makeImageTranscoder().transcode({ source, format: 'webp' })).rejects.toMatchObject(
      {
        code: 'INTERNAL',
      },
    );
  });

  it('encodes a PNG from a JPEG or WebP original, upright and with the alpha of a WebP kept', async () => {
    const jpeg = join(dir, 'phone.jpg');
    writeFileSync(
      jpeg,
      await makeSampleImage({ format: 'jpeg', width: 40, height: 30, orientation: 6 }),
    );
    const webp = join(dir, 'clear.webp');
    writeFileSync(
      webp,
      await makeSampleImage({ format: 'webp', width: 40, height: 30, alpha: true }),
    );

    const fromJpeg = await makeImageTranscoder().transcode({ source: jpeg, format: 'png' });
    const fromWebp = await makeImageTranscoder().transcode({ source: webp, format: 'png' });

    expect(await sharp(fromJpeg).metadata()).toMatchObject({
      format: 'png',
      width: 30,
      height: 40,
    });
    expect(await sharp(fromWebp).metadata()).toMatchObject({
      format: 'png',
      width: 40,
      height: 30,
      hasAlpha: true,
    });
  });

  it('applies the orientation to a JPEG and a WebP encode too', async () => {
    const source = join(dir, 'phone.jpg');
    writeFileSync(
      source,
      await makeSampleImage({ format: 'jpeg', width: 40, height: 30, orientation: 6 }),
    );

    for (const format of ['jpeg', 'webp'] as const) {
      const bytes = await makeImageTranscoder().transcode({ source, format });
      expect(await sharp(bytes).metadata()).toMatchObject({ format, width: 30, height: 40 });
    }
  });
});
