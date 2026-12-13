import { AREA_CHANNELS, wholeFrameMask } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { readMaskChannel } from './mask-channel.ts';
import { loadSharp } from './sharp-resizer.ts';

describe('readMaskChannel', () => {
  it('reads the red channel for the area edit and the green one for the detail areas, one byte a pixel, never scaled', async () => {
    const sharp = await loadSharp();
    // 3 × 2: pixel 0 is an edit area (red), pixel 4 a detail area (green), the rest is kept; the alpha is opaque
    const rgba = new Uint8Array([
      ...[255, 0, 0, 255],
      ...[0, 0, 0, 255],
      ...[0, 0, 0, 255],
      ...[0, 0, 0, 255],
      ...[0, 255, 0, 255],
      ...[0, 0, 0, 255],
    ]);
    const png = await sharp(rgba, { raw: { width: 3, height: 2, channels: 4 } })
      .png()
      .toBuffer();

    const edit = await readMaskChannel(png, AREA_CHANNELS.edit);
    const detail = await readMaskChannel(png, AREA_CHANNELS.detail);

    expect({ width: edit.width, height: edit.height }).toEqual({ width: 3, height: 2 });
    expect([...edit.values]).toEqual([255, 0, 0, 0, 0, 0]);
    expect([...detail.values]).toEqual([0, 0, 0, 0, 255, 0]);
  });

  it('reads blue as the remove areas only where red and green are under the painted level, so a white edit file holds none', async () => {
    const sharp = await loadSharp();
    // 3 × 1: a remove pixel (0, 0, 255), a white edit pixel (255, 255, 255), a detail pixel (0, 255, 0)
    const rgba = new Uint8Array([
      ...[0, 0, 255, 255],
      ...[255, 255, 255, 255],
      ...[0, 255, 0, 255],
    ]);
    const png = await sharp(rgba, { raw: { width: 3, height: 1, channels: 4 } })
      .png()
      .toBuffer();

    const remove = await readMaskChannel(png, AREA_CHANNELS.remove);
    const edit = await readMaskChannel(png, AREA_CHANNELS.edit);
    const detail = await readMaskChannel(png, AREA_CHANNELS.detail);

    expect([...remove.values]).toEqual([255, 0, 0]);
    expect([...edit.values]).toEqual([0, 255, 0]);
    // the white pixel is an edit area, not a detail one
    expect([...detail.values]).toEqual([0, 0, 255]);
  });

  it('reads the studio’s whole-frame mask as one detail area over every pixel and no edit or remove area', async () => {
    // wide enough that the file's data crosses a block of the stored stream, and a width off the byte
    const png = wholeFrameMask(1203, 800);

    const detail = await readMaskChannel(png, AREA_CHANNELS.detail);
    const edit = await readMaskChannel(png, AREA_CHANNELS.edit);
    const remove = await readMaskChannel(png, AREA_CHANNELS.remove);

    expect({ width: detail.width, height: detail.height }).toEqual({ width: 1203, height: 800 });
    expect(detail.values.every((value) => value === 255)).toBe(true);
    expect(edit.values.every((value) => value === 0)).toBe(true);
    expect(remove.values.every((value) => value === 0)).toBe(true);
  });

  it('refuses bytes that are no picture', async () => {
    await expect(readMaskChannel(new Uint8Array([1, 2, 3]), 'red')).rejects.toMatchObject({
      code: 'INTERNAL',
    });
  });
});
