import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { encodePng } from '../stub/png.ts';
import { inspectImage } from './image-inspect.ts';
import { makeSharpPixelSteps, NEAR_WHITE_MIN } from './sharp-pixel-steps.ts';

/** The RGBA pixels of a PNG as `[r, g, b, a]` rows, left to right, top to bottom. */
const pixelsOf = async (png: Uint8Array) => {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const rows: number[][] = [];
  for (let at = 0; at < data.length; at += 4) {
    rows.push([...data.subarray(at, at + 4)]);
  }
  return { rows, info };
};

describe('makeSharpPixelSteps whiten', () => {
  it('makes the near-white ground pure #FFFFFF and leaves everything below the line as it was', async () => {
    const edge = NEAR_WHITE_MIN;
    const source = encodePng(
      4,
      1,
      Uint8Array.from([
        250,
        251,
        249,
        255, // a ground painted at 250
        edge,
        edge,
        edge,
        255, // the lowest value that counts
        edge - 1,
        255,
        255,
        255, // one channel under the line: an object's tint
        200,
        120,
        40,
        255, // the object
      ]),
    );

    const { rows, info } = await pixelsOf(await makeSharpPixelSteps().whiten(source));

    expect(info).toMatchObject({ width: 4, height: 1, channels: 4 });
    expect(rows).toEqual([
      [255, 255, 255, 255],
      [255, 255, 255, 255],
      [edge - 1, 255, 255, 255],
      [200, 120, 40, 255],
    ]);
  });

  it('flattens a clear ground onto white and answers an opaque picture of the source size', async () => {
    const source = encodePng(
      2,
      1,
      Uint8Array.from([
        10,
        10,
        10,
        0, // cut out: clear
        200,
        120,
        40,
        255,
      ]),
    );

    const out = await makeSharpPixelSteps().whiten(source);
    const meta = await sharp(out).metadata();
    const { rows } = await pixelsOf(out);

    expect(meta).toMatchObject({ format: 'png', width: 2, height: 1, hasAlpha: false });
    expect(rows).toEqual([
      [255, 255, 255, 255],
      [200, 120, 40, 255],
    ]);
  });

  it('refuses bytes that are no picture', async () => {
    await expect(makeSharpPixelSteps().whiten(Uint8Array.of(1, 2, 3))).rejects.toMatchObject({
      code: 'INTERNAL',
    });
  });
});

/** A `size`² picture: `ground` on its outer ring and `inside` in the middle, as RGBA bytes. */
const framed = (size: number, ground: readonly number[], inside: readonly number[]): Uint8Array => {
  const rgba: number[] = [];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const edge = x === 0 || y === 0 || x === size - 1 || y === size - 1;
      rgba.push(...(edge ? ground : inside));
    }
  }
  return encodePng(size, size, Uint8Array.from(rgba));
};

describe('the ground of a picture', () => {
  const steps = makeSharpPixelSteps();
  const ground = (png: Uint8Array) => steps.ground(png);

  it('is white when the edge is near white and other when it is not, whatever stands inside', async () => {
    expect(await ground(framed(16, [248, 249, 247, 255], [30, 30, 30, 255]))).toBe('white');
    expect(await ground(framed(16, [40, 40, 50, 255], [255, 255, 255, 255]))).toBe('other');
  });

  it('reads a clear edge as white, the way the picture is flattened for the whiten', async () => {
    expect(await ground(framed(16, [0, 0, 0, 0], [30, 30, 30, 255]))).toBe('white');
  });

  it('is what a picture is filed with', async () => {
    const dark = framed(16, [40, 40, 50, 255], [255, 255, 255, 255]);
    const white = framed(16, [255, 255, 255, 255], [30, 30, 30, 255]);

    expect((await inspectImage(dark, { decode: true })).ground).toBe('other');
    expect((await inspectImage(white, { decode: false })).ground).toBe('white');
  });
});
