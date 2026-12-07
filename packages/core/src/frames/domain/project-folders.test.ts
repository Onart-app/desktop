import { describe, expect, it } from 'vitest';

import { foldersToTry, holdsAnyRoot, rootIsNamedBy } from './project-folders.ts';

describe('foldersToTry', () => {
  it('lists .onart\\refs and every folder that held a removed file, deepest first, never the root', () => {
    const folders = foldersToTry('E:\\out\\fern', [
      'E:\\out\\fern\\.onart\\refs\\x\\y\\ref.png',
      'E:\\out\\fern\\sub\\c.png',
    ]);

    expect(folders).toEqual([
      'E:\\out\\fern\\.onart\\refs\\x\\y',
      'E:\\out\\fern\\.onart\\refs\\x',
      'E:\\out\\fern\\.onart\\refs',
      'E:\\out\\fern\\.onart',
      'E:\\out\\fern\\sub',
    ]);
  });

  it('takes nothing of a path that climbs out of the root by `..`', () => {
    expect(foldersToTry('E:\\out', ['E:\\out\\a\\..\\..\\lead\\b.png'])).toEqual([
      'E:\\out\\.onart\\refs',
      'E:\\out\\.onart',
    ]);
  });

  it('lists a folder once, whatever its letter case, and ignores a path outside the root', () => {
    const folders = foldersToTry('E:\\out', [
      'E:\\out\\Sub\\a.png',
      'e:\\OUT\\sub\\b.png',
      'D:\\elsewhere\\c.png',
    ]);
    expect(folders.filter((folder) => folder.toLowerCase() === 'e:\\out\\sub')).toHaveLength(1);
    expect(folders.some((folder) => folder.startsWith('D:'))).toBe(false);
  });
});

describe('rootIsNamedBy', () => {
  it('is true for a root whose last segment is the slug, in any letter case, with a trailing slash', () => {
    expect(rootIsNamedBy('E:\\gallery\\Fern', 'fern')).toBe(true);
    expect(rootIsNamedBy('E:\\gallery\\fern\\', 'FERN')).toBe(true);
  });

  it('is false for any other root', () => {
    expect(rootIsNamedBy('E:\\my pictures', 'fern')).toBe(false);
    expect(rootIsNamedBy('E:\\fern\\out', 'fern')).toBe(false);
  });
});

describe('holdsAnyRoot', () => {
  it('is true for another project root and for a folder that holds one', () => {
    const others = ['E:\\out\\fern\\nested'];
    expect(holdsAnyRoot('E:\\out\\fern\\nested', others)).toBe(true);
    expect(holdsAnyRoot('e:\\OUT\\fern', others)).toBe(true);
    expect(holdsAnyRoot('E:\\out\\fern\\other', others)).toBe(false);
    expect(holdsAnyRoot('E:\\out\\fern\\nested2', others)).toBe(false);
  });
});
