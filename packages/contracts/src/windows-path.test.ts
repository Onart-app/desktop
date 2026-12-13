import { describe, expect, it } from 'vitest';

import { windowsBasename, windowsDirname, windowsJoin } from './windows-path.ts';

describe('windows path text', () => {
  it('joins under a folder, a drive top or a trailing separator as one backslash path', () => {
    expect(windowsJoin('D:\\Onart', 'resources', 'x.json')).toBe('D:\\Onart\\resources\\x.json');
    expect(windowsJoin('F:\\', 'data')).toBe('F:\\data');
    expect(windowsJoin('F:\\Studio\\', 'data')).toBe('F:\\Studio\\data');
  });

  it('cuts a path into its folder and its name, a root being its own folder', () => {
    expect(windowsDirname('F:\\My Onart\\App')).toBe('F:\\My Onart');
    expect(windowsBasename('F:\\My Onart\\App\\')).toBe('App');
    expect(windowsDirname('F:\\app')).toBe('F:\\');
    expect(windowsDirname('F:\\')).toBe('F:\\');
    expect(windowsBasename('F:\\')).toBe('');
    expect(windowsDirname('\\\\host\\share\\a')).toBe('\\\\host\\share\\');
  });
});
