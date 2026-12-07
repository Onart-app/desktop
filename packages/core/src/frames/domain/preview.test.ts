import { describe, expect, it } from 'vitest';

import { parsePreviewSize, PREVIEW_SIZES, previewFileName } from './preview.ts';

describe('parsePreviewSize', () => {
  it('knows each size by its canonical spelling', () => {
    expect(PREVIEW_SIZES.map((size) => parsePreviewSize(String(size)))).toEqual([256, 768, 1600]);
  });

  it('refuses every spelling that is not a canonical size', () => {
    for (const text of [
      '',
      '0',
      '255',
      '300',
      '2048',
      '0256',
      '256.0',
      '+256',
      ' 256',
      '256 ',
      '1e3',
      'abc',
    ]) {
      expect(parsePreviewSize(text), JSON.stringify(text)).toBeUndefined();
    }
  });
});

describe('previewFileName', () => {
  it('is the frame id and the size', () => {
    expect(previewFileName('frm_0123456789', 768)).toBe('frm_0123456789_768.webp');
  });
});
