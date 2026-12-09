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

  it('shows the wallpaper under the shade and the O over it in the ink of the dark look, the same each time', async () => {
    const sharp = loadSharp(REPO);
    const frame = readFileSync(firstWallpaperFile(REPO));
    const numbers = bannerNumbers(REPO);
    const pixels = await drawBanner(sharp, frame, numbers);
    const { width, height } = SIDEBAR_SIZE;
    const channel = (x: number, y: number): number => pixels[(y * width + x) * 3] ?? 0;
    const mark = width * numbers.markShare;
    // the middle of the O's left side: the stroke is 1/6 of the O's width, its centre 1/12 in from the O's edge
    const stroke = channel(Math.round((width - mark) / 2 + mark / 12), Math.floor(height / 2));
    expect(stroke).toBe(numbers.ink[0]);
    // the page is the wallpaper under the shade: never brighter than the shade lets any picture be
    const brightest = Math.max(...Array.from({ length: width }, (_, x) => channel(x, 2)));
    expect(brightest).toBeLessThanOrEqual(Math.ceil(255 * (1 - numbers.shade)));
    expect(await drawBanner(sharp, frame, numbers)).toEqual(pixels);
  });
});
