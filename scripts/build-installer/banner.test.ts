import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { SIDEBAR_SIZE } from '../draw-icons/derive.ts';
import { bannerNumbers, drawBanner, drawSidebar, firstWallpaperFile, loadSharp } from './banner.ts';

const REPO = join(import.meta.dirname, '..', '..');

describe('the installer band', () => {
  it('is drawn from the first wallpaper as a 24-bit bitmap of the size NSIS draws it at', async () => {
    const bmp = await drawSidebar(REPO);
    expect(bmp.toString('latin1', 0, 2)).toBe('BM');
    expect(bmp.readInt32LE(18)).toBe(SIDEBAR_SIZE.width);
    expect(bmp.readInt32LE(22)).toBe(SIDEBAR_SIZE.height);
    expect(bmp.readUInt16LE(28)).toBe(24);
    expect(bmp.length).toBe(54 + SIDEBAR_SIZE.width * 3 * SIDEBAR_SIZE.height);
  });

  it('shows the wallpaper sharp through the O and dimmed over the page', async () => {
    const sharp = loadSharp(REPO);
    const frame = readFileSync(firstWallpaperFile(REPO));
    const pixels = await drawBanner(sharp, frame, bannerNumbers(REPO));
    const { width, height } = SIDEBAR_SIZE;
    const brightness = (x: number, y: number): number => {
      const at = (y * width + x) * 3;
      return ((pixels[at] ?? 0) + (pixels[at + 1] ?? 0) + (pixels[at + 2] ?? 0)) / 3;
    };
    const mean = (xs: number[], ys: number[]): number => {
      const all = ys.flatMap((y) => xs.map((x) => brightness(x, y)));
      return all.reduce((sum, one) => sum + one, 0) / all.length;
    };
    const middle = height / 2;
    // the O's stroke (its left side, between the outer edge and the counter) against the page's corner strip beside it
    const stroke = mean(
      [width / 2 - 52, width / 2 - 51, width / 2 - 50],
      [middle - 1, middle, middle + 1],
    );
    const corner = mean([2, 3, 4, 5], [2, 3, 4, 5]);
    expect(stroke).toBeGreaterThan(corner);
    // and the same band is drawn each time
    expect(await drawBanner(sharp, frame, bannerNumbers(REPO))).toEqual(pixels);
  });
});
