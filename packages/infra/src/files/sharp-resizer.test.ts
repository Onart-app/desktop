import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { encodePng } from '../stub/png.ts';
import { makeSampleImage } from './sample-images.ts';
import { makeSharpResizer } from './sharp-resizer.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-resizer-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A small PNG with a gradient, so a lossy encode has something to do. */
const writePng = (name: string, width: number, height: number): string => {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    rgba.set([i % 251, (i >> 3) % 241, (i >> 5) % 239, 255], i * 4);
  }
  const path = join(dir, name);
  writeFileSync(path, encodePng(width, height, rgba));
  return path;
};

describe('makeSharpResizer', () => {
  it('writes a WebP whose long side is the requested one, keeping the aspect', async () => {
    const source = writePng('wide.png', 1000, 600);
    const target = join(dir, 'thumbs', 'a_256.webp');

    await makeSharpResizer().toWebp({ source, target, longSide: 256 });

    const meta = await sharp(target).metadata();
    expect(meta).toMatchObject({ format: 'webp', width: 256, height: 154 });
    expect(readFileSync(target).subarray(0, 4).toString('latin1')).toBe('RIFF');
    // a temp name never stays behind
    expect(readdirSync(join(dir, 'thumbs'))).toEqual(['a_256.webp']);
  });

  it('scales a tall image by its height', async () => {
    const source = writePng('tall.png', 300, 900);
    const target = join(dir, 't.webp');

    await makeSharpResizer().toWebp({ source, target, longSide: 768 });

    expect(await sharp(target).metadata()).toMatchObject({ width: 256, height: 768 });
  });

  it('never upscales: a smaller original keeps its own size', async () => {
    const source = writePng('small.png', 200, 120);
    const target = join(dir, 's.webp');

    await makeSharpResizer().toWebp({ source, target, longSide: 1600 });

    expect(await sharp(target).metadata()).toMatchObject({
      format: 'webp',
      width: 200,
      height: 120,
    });
  });

  it('strips metadata', async () => {
    const source = join(dir, 'exif.png');
    await sharp(writePng('plain.png', 64, 64))
      .withExif({ IFD0: { Copyright: 'someone' } })
      .toFile(source);
    const target = join(dir, 'e.webp');

    await makeSharpResizer().toWebp({ source, target, longSide: 256 });

    const meta = await sharp(target).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.icc).toBeUndefined();
  });

  it('answers NOT_FOUND for a missing source and writes nothing', async () => {
    const target = join(dir, 'thumbs', 'm.webp');

    await expect(
      makeSharpResizer().toWebp({ source: join(dir, 'gone.png'), target, longSide: 256 }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(existsSync(target)).toBe(false);
  });

  it('answers INTERNAL for bytes that are not an image and leaves no half file', async () => {
    const source = join(dir, 'bad.png');
    writeFileSync(source, 'not a png');
    const target = join(dir, 'thumbs', 'b.webp');

    await expect(
      makeSharpResizer().toWebp({ source, target, longSide: 256 }),
    ).rejects.toMatchObject({
      code: 'INTERNAL',
    });
    expect(readdirSync(join(dir, 'thumbs'))).toEqual([]);
  });

  it('never touches the source', async () => {
    const source = writePng('keep.png', 400, 400);
    const before = readFileSync(source);

    await makeSharpResizer().toWebp({ source, target: join(dir, 'k.webp'), longSide: 256 });

    expect(readFileSync(source).equals(before)).toBe(true);
  });

  it('applies the EXIF orientation first: a phone photo is encoded upright, and from a WebP or JPEG', async () => {
    const source = join(dir, 'phone.jpg');
    writeFileSync(
      source,
      await makeSampleImage({ format: 'jpeg', width: 400, height: 200, orientation: 6 }),
    );
    const target = join(dir, 'p.webp');

    await makeSharpResizer().toWebp({ source, target, longSide: 100 });

    expect(await sharp(target).metadata()).toMatchObject({ width: 50, height: 100 });
    const webp = join(dir, 'in.webp');
    writeFileSync(webp, await makeSampleImage({ format: 'webp', width: 80, height: 40 }));
    await makeSharpResizer().toWebp({ source: webp, target: join(dir, 'w.webp'), longSide: 40 });
    expect(await sharp(join(dir, 'w.webp')).metadata()).toMatchObject({ width: 40, height: 20 });
  });
});
