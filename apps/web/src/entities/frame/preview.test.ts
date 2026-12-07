import { describe, expect, it } from 'vitest';

import { tilePreviewUrl, tilePreviewWidth } from './preview.ts';

describe('tilePreviewWidth', () => {
  it('takes the small preview while its long side covers the tile in device pixels', () => {
    expect(tilePreviewWidth(256, 120, 1)).toBe(256);
    expect(tilePreviewWidth(120, 128, 2)).toBe(256);
  });

  it('steps up to 768 px when the tile is bigger or the screen is sharper', () => {
    expect(tilePreviewWidth(257, 100, 1)).toBe(768);
    expect(tilePreviewWidth(200, 200, 2)).toBe(768);
    expect(tilePreviewWidth(768, 400, 1)).toBe(768);
  });

  it('never leaves a preview stretched over a tile it does not cover', () => {
    // the sizes that blurred: a wide tile of a big row, a 4:5 tile of the largest row on a 1.25 screen
    expect(tilePreviewWidth(900, 400, 1)).toBe(1600);
    expect(tilePreviewWidth(576, 720, 1.25)).toBe(1600);
    expect(tilePreviewWidth(1280, 720, 1)).toBe(1600);
    expect(tilePreviewWidth(2400, 720, 2)).toBe(1600);
  });

  it('asks the same of a tile whichever slider position or window width laid it out', () => {
    for (let side = 120; side <= 1700; side += 8) {
      for (const ratio of [1, 1.25, 1.5, 2, 3]) {
        const asked = tilePreviewWidth(side, side * 0.6, ratio);
        expect(asked >= Math.min(side * ratio, 1600)).toBe(true);
      }
    }
  });

  it('treats a ratio below 1 as 1', () => {
    expect(tilePreviewWidth(256, 100, 0.5)).toBe(256);
  });
});

describe('tilePreviewUrl', () => {
  it('asks the studio for the preview of the frame', () => {
    expect(tilePreviewUrl('frm_0123456789', 300, 200, 1)).toBe('/files/frm_0123456789?w=768');
    expect(tilePreviewUrl('frm_0123456789', 100, 80, 1)).toBe('/files/frm_0123456789?w=256');
    expect(tilePreviewUrl('frm_0123456789', 1000, 700, 1)).toBe('/files/frm_0123456789?w=1600');
  });
});
