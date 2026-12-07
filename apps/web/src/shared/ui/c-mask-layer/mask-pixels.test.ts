import { describe, expect, it } from 'vitest';

import {
  detailFromMaskPixels,
  fromMaskPixels,
  isUnpainted,
  moveArea,
  removeFromMaskPixels,
  toMaskPixels,
} from './mask-pixels.ts';

/** Two pixels: nothing painted, then painted at `alpha`. */
const coverage = (alpha: number): Uint8ClampedArray =>
  Uint8ClampedArray.from([255, 255, 255, 0, 255, 255, 255, alpha]);

describe('the export', () => {
  it('is opaque black where nothing is painted and white where it is, red 255 = repaint', () => {
    expect([...toMaskPixels(coverage(255))]).toEqual([0, 0, 0, 255, 255, 255, 255, 255]);
  });

  it('keeps the soft edge of a stroke as a grey in the red channel, never in alpha', () => {
    const out = toMaskPixels(coverage(100));
    expect(out[4]).toBe(100);
    expect(out[7]).toBe(255);
  });
});

describe('a stored mask coming back', () => {
  it('reads the red channel only: a grey, an RGB and an RGBA file alike', () => {
    const grey = Uint8ClampedArray.from([200, 200, 200, 255]);
    const rgba = Uint8ClampedArray.from([200, 9, 3, 7]);
    expect([...fromMaskPixels(grey)]).toEqual([255, 255, 255, 200]);
    expect([...fromMaskPixels(rgba)]).toEqual([255, 255, 255, 200]);
  });

  it('round-trips with the export', () => {
    const painted = coverage(180);
    const again = fromMaskPixels(toMaskPixels(Uint8ClampedArray.from(painted)));
    expect(again[3]).toBe(0);
    expect(again[7]).toBe(180);
  });
});

/** A row of white pixels with these alphas. */
const row = (...alphas: number[]): Uint8ClampedArray =>
  Uint8ClampedArray.from(alphas.flatMap((alpha) => [255, 255, 255, alpha]));
const alphasOf = (rgba: Uint8ClampedArray): number[] =>
  Array.from({ length: rgba.length / 4 }, (_, i) => rgba[i * 4 + 3] ?? 0);

describe('detail areas', () => {
  it('go to the file in the green channel, and edit areas stay in red; the file reads back as it was written', () => {
    const file = toMaskPixels(row(200, 0), { detail: row(0, 180) });
    expect([...file]).toEqual([200, 0, 0, 255, 0, 180, 0, 255]);
    const detail = detailFromMaskPixels(Uint8ClampedArray.from(file));
    expect(detail === undefined ? [] : alphasOf(detail)).toEqual([0, 180]);
    expect(alphasOf(fromMaskPixels(Uint8ClampedArray.from(file)))).toEqual([200, 0]);
  });

  it('are not read from the blue of a remove area', () => {
    const file = toMaskPixels(row(0, 0), { remove: row(0, 200) });
    expect(detailFromMaskPixels(Uint8ClampedArray.from(file))).toBeUndefined();
  });

  it('are not read from the white file an area edit alone has always sent', () => {
    const white = toMaskPixels(row(200, 0));
    expect([...white]).toEqual([200, 200, 200, 255, 0, 0, 0, 255]);
    expect(detailFromMaskPixels(Uint8ClampedArray.from(white))).toBeUndefined();
  });

  it('change kind by a drop: the area under the pointer moves plane with its pixels, its neighbours stay', () => {
    const edit = row(255, 100, 0, 255);
    const detail = row(0, 0, 0, 0);
    expect(moveArea(edit, detail, 4, { x: 1, y: 0 })).toBe(2);
    expect(alphasOf(detail)).toEqual([255, 100, 0, 0]);
    expect(alphasOf(edit)).toEqual([0, 0, 0, 255]);
    expect(moveArea(edit, detail, 4, { x: 1, y: 0 })).toBe(0);
  });
});

describe('remove areas', () => {
  it('go to the file in the blue channel beside the fix areas in red and the detail areas in green, and every kind reads back', () => {
    const file = toMaskPixels(row(200, 0, 0), { detail: row(0, 180, 0), remove: row(0, 0, 220) });
    expect([...file]).toEqual([200, 0, 0, 255, 0, 180, 0, 255, 0, 0, 220, 255]);
    const remove = removeFromMaskPixels(Uint8ClampedArray.from(file));
    expect(remove === undefined ? [] : alphasOf(remove)).toEqual([0, 0, 220]);
    const detail = detailFromMaskPixels(Uint8ClampedArray.from(file));
    expect(detail === undefined ? [] : alphasOf(detail)).toEqual([0, 180, 0]);
    expect(alphasOf(fromMaskPixels(Uint8ClampedArray.from(file)))).toEqual([200, 0, 0]);
  });

  it('are not read from the white file an area edit alone has always sent, whatever its soft edge', () => {
    const white = toMaskPixels(row(200, 100, 0));
    expect([...white]).toEqual([200, 200, 200, 255, 100, 100, 100, 255, 0, 0, 0, 255]);
    expect(removeFromMaskPixels(Uint8ClampedArray.from(white))).toBeUndefined();
  });

  it('keep the white file for fix areas alone, and take the channel form for a remove area alone', () => {
    const fix = toMaskPixels(row(255, 0));
    expect(fix[1]).toBe(255);
    const remove = toMaskPixels(row(0, 0), { remove: row(255, 0) });
    expect([...remove.slice(0, 3)]).toEqual([0, 0, 255]);
  });
});

describe('isUnpainted', () => {
  it('is true only while every alpha is 0', () => {
    expect(isUnpainted(coverage(0))).toBe(true);
    expect(isUnpainted(coverage(1))).toBe(false);
  });
});
