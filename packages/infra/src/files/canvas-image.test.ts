import { describe, expect, it } from 'vitest';

import { growBytes, maskBytes, resampleBytes } from './canvas-image.ts';
import { loadSharp } from './sharp-resizer.ts';

/** A `width` × `height` RGBA picture, every pixel the colour `at` gives. */
const picture = async (
  width: number,
  height: number,
  at: (x: number, y: number) => [number, number, number, number],
): Promise<Uint8Array> => {
  const sharp = await loadSharp();
  const raw = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      raw.set(at(x, y), (y * width + x) * 4);
    }
  }
  return sharp(raw, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
};

/** The RGBA of a PNG and its size. */
const decoded = async (bytes: Uint8Array) => {
  const sharp = await loadSharp();
  const { data, info } = await sharp(bytes)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const pixel = (x: number, y: number) => [
    ...data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4),
  ];
  return { width: info.width, height: info.height, pixel };
};

describe('growBytes', () => {
  it('copies the edge pixels into the margins, opaque, and keeps the picture’s own alpha where it is', async () => {
    // a 4 × 4 picture: red left of x = 2, blue from it, and a fully transparent pixel at (1, 1)
    const source = await picture(4, 4, (x, y) =>
      x === 1 && y === 1 ? [9, 9, 9, 0] : x < 2 ? [255, 0, 0, 128] : [0, 0, 255, 128],
    );

    const grown = await decoded(
      await growBytes(source, {
        visible: { left: 0, top: 0, width: 4, height: 4 },
        margins: { left: 3, top: 0, right: 0, bottom: 2 },
      }),
    );

    expect([grown.width, grown.height]).toEqual([7, 6]);
    expect(grown.pixel(0, 0)).toEqual([255, 0, 0, 255]);
    expect(grown.pixel(1, 5)).toEqual([255, 0, 0, 255]);
    expect(grown.pixel(6, 5)).toEqual([0, 0, 255, 255]);
    expect(grown.pixel(3 + 1, 1)[3]).toBe(0);
    expect(grown.pixel(3, 0)).toEqual([255, 0, 0, 128]);
  });

  it('cuts the visible box first, so a canvas that grows one side and cuts another has the size asked', async () => {
    const source = await picture(10, 8, (x) => [x * 20, 0, 0, 255]);

    const grown = await decoded(
      await growBytes(source, {
        visible: { left: 4, top: 0, width: 6, height: 8 },
        margins: { left: 0, top: 0, right: 5, bottom: 0 },
      }),
    );

    expect([grown.width, grown.height]).toEqual([11, 8]);
    expect(grown.pixel(0, 0)[0]).toBe(80);
    expect(grown.pixel(10, 3)[0]).toBe(180);
  });
});

describe('maskBytes and resampleBytes', () => {
  it('masks white outside the kept box and black inside it, and the whole picture when nothing is kept', async () => {
    const mask = await decoded(
      await maskBytes({ width: 6, height: 4 }, { left: 2, top: 1, width: 3, height: 2 }),
    );
    const all = await decoded(
      await maskBytes({ width: 6, height: 4 }, { left: 2, top: 1, width: 0, height: 0 }),
    );

    expect([mask.width, mask.height]).toEqual([6, 4]);
    expect(mask.pixel(0, 0)).toEqual([255, 255, 255, 255]);
    expect(mask.pixel(2, 1)).toEqual([0, 0, 0, 255]);
    expect(mask.pixel(4, 2)).toEqual([0, 0, 0, 255]);
    expect(mask.pixel(5, 2)).toEqual([255, 255, 255, 255]);
    expect(all.pixel(3, 2)).toEqual([255, 255, 255, 255]);
  });

  it('scales to exactly the size asked', async () => {
    const source = await picture(30, 20, () => [10, 20, 30, 255]);

    const scaled = await decoded(await resampleBytes(source, { width: 77, height: 5 }));

    expect([scaled.width, scaled.height]).toEqual([77, 5]);
  });
});
