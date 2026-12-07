import { describe, expect, it } from 'vitest';

import { commandLineArgs, isInsideFolder } from './process-facts.ts';

describe('commandLineArgs', () => {
  it('splits on whitespace and groups quotes', () => {
    expect(commandLineArgs('"C:\\Program Files\\a.exe" -x  "b c" d\\"e')).toEqual([
      'C:\\Program Files\\a.exe',
      '-x',
      'b c',
      'd"e',
    ]);
  });

  it('halves backslashes before a quote and keeps the others', () => {
    expect(commandLineArgs('"E:\\a b\\\\" E:\\c\\d')).toEqual(['E:\\a b\\', 'E:\\c\\d']);
  });

  it('keeps an empty quoted argument', () => {
    expect(commandLineArgs('a "" b')).toEqual(['a', '', 'b']);
  });
});

describe('isInsideFolder', () => {
  it('compares case-insensitively with either slash, and not by bare prefix', () => {
    expect(
      isInsideFolder('e:/mystudio/engines/comfy/python/x.exe', 'E:\\MyStudio\\engines\\comfy'),
    ).toBe(true);
    expect(
      isInsideFolder('E:\\MyStudio\\engines\\comfy2\\x.exe', 'E:\\MyStudio\\engines\\comfy'),
    ).toBe(false);
  });
});
