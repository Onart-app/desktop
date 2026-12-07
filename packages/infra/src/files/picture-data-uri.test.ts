import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { encodePng } from '../stub/png.ts';
import { readPictureDataUri } from './picture-data-uri.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-picture-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A PNG of `width` x `height`, red, with the given alpha. */
const writePng = (name: string, width: number, height: number, alpha = 255): string => {
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    rgba.set([200, 30, 30, alpha], i * 4);
  }
  const path = join(dir, name);
  writeFileSync(path, encodePng(width, height, rgba));
  return path;
};

const decode = (uri: string): Buffer =>
  Buffer.from(uri.slice('data:image/jpeg;base64,'.length), 'base64');

describe('readPictureDataUri', () => {
  it('answers a JPEG data URI whose long side fits the limit and keeps the proportions', async () => {
    const uri = await readPictureDataUri(writePng('wide.png', 400, 200), 100);

    expect(uri.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(await sharp(decode(uri)).metadata()).toMatchObject({
      format: 'jpeg',
      width: 100,
      height: 50,
    });
  });

  it('never enlarges a small picture', async () => {
    const uri = await readPictureDataUri(writePng('small.png', 40, 30), 1024);
    expect(await sharp(decode(uri)).metadata()).toMatchObject({ width: 40, height: 30 });
  });

  it('takes only the crop’s rectangle, and refuses one that reaches outside the picture', async () => {
    const path = writePng('big.png', 400, 200);
    const uri = await readPictureDataUri(path, 1024, undefined, {
      x: 50,
      y: 20,
      width: 60,
      height: 40,
    });
    expect(await sharp(decode(uri)).metadata()).toMatchObject({ width: 60, height: 40 });

    await expect(
      readPictureDataUri(path, 1024, undefined, { x: 380, y: 0, width: 60, height: 40 }),
    ).rejects.toMatchObject({ code: 'INTERNAL' });
  });

  it('flattens transparent pixels onto white', async () => {
    const uri = await readPictureDataUri(writePng('clear.png', 40, 30, 0), 1024);
    const { data } = await sharp(decode(uri)).raw().toBuffer({ resolveWithObject: true });
    expect([...data.subarray(0, 3)].every((v) => v > 250)).toBe(true);
  });

  it('is NOT_FOUND for a missing file and INTERNAL for one that is no picture', async () => {
    const missing = readPictureDataUri(join(dir, 'gone.png'), 100);
    await expect(missing).rejects.toMatchObject({ code: 'NOT_FOUND' });
    const text = join(dir, 'text.png');
    writeFileSync(text, 'not a picture');
    await expect(readPictureDataUri(text, 100)).rejects.toMatchObject({ code: 'INTERNAL' });
  });
});

describe('readPictureDataUri with an area', () => {
  /** A grey PNG of `size` x `size`. */
  const grey = (size: number): Uint8Array => {
    const rgba = new Uint8Array(size * size * 4);
    for (let i = 0; i < size * size; i += 1) {
      rgba.set([110, 110, 110, 255], i * 4);
    }
    return encodePng(size, size, rgba);
  };

  /** A mask of `size` x `size`: red 255 inside the square `from..to`, 0 elsewhere (the studio's convention). */
  const mask = (size: number, from: number, to: number): Uint8Array => {
    const rgba = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const inside = x >= from && x <= to && y >= from && y <= to;
        rgba.set([inside ? 255 : 0, 0, 0, 255], (y * size + x) * 4);
      }
    }
    return encodePng(size, size, rgba);
  };

  const pixelsOf = async (uri: string) => {
    const { data, info } = await sharp(decode(uri)).raw().toBuffer({ resolveWithObject: true });
    return (x: number, y: number): number[] => [
      ...data.subarray((y * info.width + x) * 3, (y * info.width + x) * 3 + 3),
    ];
  };

  const isRed = ([r, g, b]: number[]): boolean =>
    (r ?? 0) > 200 && (g ?? 255) < 80 && (b ?? 255) < 80;

  it('draws the area’s edge in red on the shrunk picture, and nothing inside or outside it', async () => {
    // a 400 px picture shrunk to 200: the 400 px mask is scaled with it
    const uri = await readPictureDataUri(grey(400), 200, mask(400, 100, 299));
    const at = await pixelsOf(uri);

    expect(isRed(at(51, 100))).toBe(true);
    expect(isRed(at(100, 51))).toBe(true);
    expect(isRed(at(100, 100))).toBe(false);
    expect(isRed(at(10, 10))).toBe(false);
    expect(isRed(at(30, 100))).toBe(false);
  });

  it('is the picture as it is without an area', async () => {
    const at = await pixelsOf(await readPictureDataUri(grey(100), 100));
    expect(isRed(at(25, 50))).toBe(false);
  });
});
