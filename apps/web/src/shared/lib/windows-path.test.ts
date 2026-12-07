import { describe, expect, it } from 'vitest';

import { parentFolder, shortPath, tidyPath } from './windows-path.ts';

describe('parentFolder', () => {
  it('cuts the last segment, whatever the separator and a trailing one', () => {
    expect(parentFolder('E:\\Fern\\site\\')).toBe('E:\\Fern');
    expect(parentFolder('E:/Fern/x')).toBe('E:/Fern');
  });

  it('is null at a drive root', () => {
    expect(parentFolder('E:\\')).toBeNull();
  });
});

describe('tidyPath', () => {
  it('tidies the end of a folder but keeps a drive root', () => {
    expect(tidyPath('E:\\MyStudio\\engines\\comfy\\')).toBe('E:\\MyStudio\\engines\\comfy');
    expect(tidyPath('E:/a//')).toBe('E:/a');
    expect(tidyPath('E:\\')).toBe('E:\\');
    expect(tidyPath('E:')).toBe('E:\\');
  });
});

describe('shortPath', () => {
  it('keeps the drive and the last two folders of a long path', () => {
    expect(shortPath('E:\\MyStudio\\.cache\\tmp\\6.6d\\run\\data-1\\projects')).toBe(
      'E:\\…\\data-1\\projects',
    );
  });

  it('keeps only the last folder, whole, when the last two pass the limit', () => {
    const long =
      'E:\\Large campaigns XY\\Main workspace A XYZ\\News\\Autumn work 1\\Main workspace A';
    expect(shortPath(long, 32)).toBe('E:\\…\\Main workspace A');
    expect(shortPath('E:\\Large campaigns XY\\Main workspace A XYZ', 32)).toBe(
      'E:\\…\\Main workspace A XYZ',
    );
  });

  it('returns a short path, or a folder right on the drive, whole', () => {
    expect(shortPath('F:\\Art\\Gallery')).toBe('F:\\Art\\Gallery');
    expect(shortPath('F:\\Artwork-of-the-year', 10)).toBe('F:\\Artwork-of-the-year');
  });
});
