import { describe, expect, it } from 'vitest';

import { assertBelow, assertDirectlyInTrash, trashRootOf } from './trash-path.ts';
import { makeMemorySessionFolders } from '../../projects/testing/index.ts';

describe('trashRootOf', () => {
  it('puts a normal workspace’s trash in the gallery and the anonymous session’s beside its frames', () => {
    const places = { gallery: () => 'F:\\Gallery\\', sessions: makeMemorySessionFolders() };
    expect(trashRootOf({ id: 'wsp_aaaaaaaaaa', kind: 'normal' }, places)).toBe(
      'F:\\Gallery\\_trash',
    );
    expect(trashRootOf({ id: 'wsp_bbbbbbbbbb', kind: 'anonymous' }, places)).toBe(
      'E:\\data\\anonymous\\wsp_bbbbbbbbbb\\_trash',
    );
  });
});

describe('assertDirectlyInTrash', () => {
  it('passes a file standing directly in a _trash folder, on any drive and in any case', () => {
    expect(assertDirectlyInTrash('F:\\old\\_trash\\a.png')).toBe('F:\\old\\_trash\\a.png');
    expect(assertDirectlyInTrash('F:\\_TRASH\\a.png')).toBe('F:\\_TRASH\\a.png');
  });

  it.each([
    ['a relative path', 'old\\_trash\\a.png'],
    ['a bare trash folder', '_trash\\a.png'],
    ['a drive-relative path', 'F:_trash\\a.png'],
    ['a way out with ..', 'F:\\old\\_trash\\..\\a.png'],
    ['the folder itself', 'F:\\old\\_trash\\'],
  ])('refuses %s', (_name, path) => {
    expect(() => assertDirectlyInTrash(path)).toThrow(/not under/);
  });
});

describe('assertBelow', () => {
  it('returns a path below the base as it is, in any letter case and with slashes', () => {
    expect(assertBelow('E:\\out', 'E:\\out\\t\\a.png')).toBe('E:\\out\\t\\a.png');
    expect(assertBelow('e:\\OUT\\', 'E:\\out\\a.png')).toBe('E:\\out\\a.png');
    expect(assertBelow('E:\\out', 'E:/out/a.png')).toBe('E:/out/a.png');
  });

  it.each([
    ['the base itself', 'E:\\out'],
    ['the base with a separator', 'E:\\out\\'],
    ['a sibling of the same prefix', 'E:\\outside\\a.png'],
    ['a way out with ..', 'E:\\out\\..\\a.png'],
    ['a . segment', 'E:\\out\\.\\a.png'],
    ['another drive', 'D:\\out\\a.png'],
    ['a doubled separator', 'E:\\out\\\\a.png'],
  ])('refuses %s', (_name, path) => {
    expect(() => assertBelow('E:\\out', path)).toThrow(/not under/);
  });
});
