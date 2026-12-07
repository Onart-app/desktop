import { describe, expect, it } from 'vitest';

import { imageFilesOf, pastedName, prefilter } from './image-files.ts';

/** A file of `size` bytes without allocating them. */
function fileOf(name: string, type: string, size = 10): File {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

describe('imageFilesOf', () => {
  it('keeps picture files, the unsupported kinds too, and drops the rest', () => {
    const png = fileOf('a.png', 'image/png');
    const gif = fileOf('b.gif', 'image/gif');
    const txt = fileOf('c.txt', 'text/plain');
    expect(imageFilesOf([png, gif, txt])).toEqual([png, gif]);
  });

  it('reads a file with no type by its extension', () => {
    const jpg = fileOf('photo.JPG', '');
    const heic = fileOf('photo.heic', '');
    const none = fileOf('notes', '');
    expect(imageFilesOf([jpg, heic, none])).toEqual([jpg, heic]);
  });

  it('answers nothing for nothing', () => {
    expect(imageFilesOf(null)).toEqual([]);
    expect(imageFilesOf(undefined)).toEqual([]);
  });
});

describe('pastedName', () => {
  it('is paste-YYYYMMDD-HHmmss with the extension of the type, in local time', () => {
    const now = new Date(2026, 9, 18, 9, 5, 7);
    expect(pastedName('image/png', now)).toBe('paste-20261018-090507.png');
    expect(pastedName('image/jpeg', now)).toBe('paste-20261018-090507.jpg');
    expect(pastedName('image/webp', now)).toBe('paste-20261018-090507.webp');
  });

  it('keeps an unsupported type visible and falls back to png without one', () => {
    const now = new Date(2026, 0, 2, 3, 4, 5);
    expect(pastedName('image/gif', now)).toBe('paste-20260102-030405.gif');
    expect(pastedName('', now)).toBe('paste-20260102-030405.png');
  });
});

describe('prefilter', () => {
  it('sends PNG, JPEG, WebP, TIFF, AVIF and GIF and refuses the rest by reason', () => {
    const png = fileOf('a.png', 'image/png');
    const jpg = fileOf('b.jpg', 'image/jpeg');
    const webp = fileOf('c.webp', 'image/webp');
    const gif = fileOf('d.gif', 'image/gif');
    const tiff = fileOf('d2.tif', '');
    const heic = fileOf('e.heic', 'image/heic');
    const big = fileOf('f.png', 'image/png', 200 * 1024 * 1024 + 1);
    const exact = fileOf('g.png', 'image/png', 200 * 1024 * 1024);
    const result = prefilter([png, jpg, webp, gif, tiff, heic, big, exact]);
    expect(result.send).toEqual([png, jpg, webp, gif, tiff, exact]);
    expect(result.refused).toEqual([
      { name: 'e.heic', reason: 'format' },
      { name: 'f.png', reason: 'too-large' },
    ]);
  });

  it('takes a typeless file by its extension', () => {
    expect(prefilter([fileOf('a.jpeg', '')]).send).toHaveLength(1);
    expect(prefilter([fileOf('a.bin', '')]).refused).toEqual([{ name: 'a.bin', reason: 'format' }]);
  });
});
