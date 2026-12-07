import { describe, expect, it } from 'vitest';

import {
  PathPairSchema,
  WindowsAbsolutePathSchema,
  pathPairFromWindows,
  pathPairFromWsl,
  resolvePathArg,
} from './paths.ts';

const DISTRO = 'Ubuntu-24.04';

describe('pathPairFromWindows', () => {
  it.each([
    ['E:\\MyStudio\\data', 'E:\\MyStudio\\data', '/mnt/e/MyStudio/data'],
    ['e:/MyStudio/data/', 'E:\\MyStudio\\data', '/mnt/e/MyStudio/data'],
    ['C:\\', 'C:\\', '/mnt/c'],
    [
      '\\\\wsl.localhost\\Ubuntu\\home\\me\\x y',
      '\\\\wsl.localhost\\Ubuntu\\home\\me\\x y',
      '/home/me/x y',
    ],
    ['\\\\wsl$\\Ubuntu\\tmp', '\\\\wsl.localhost\\Ubuntu\\tmp', '/tmp'],
    ['\\\\wsl.localhost\\Ubuntu\\', '\\\\wsl.localhost\\Ubuntu', '/'],
  ])('%s', (input, win, wsl) => {
    expect(pathPairFromWindows(input)).toEqual({ win, wsl });
  });

  it.each(['relative\\path', '\\\\server\\share\\x'])('rejects %s', (input) => {
    expect(() => pathPairFromWindows(input)).toThrow(RangeError);
    expect(WindowsAbsolutePathSchema.safeParse(input).success).toBe(false);
  });
});

describe('pathPairFromWindows: traversal and illegal characters', () => {
  it.each([
    'E:\\a\\..\\b',
    'E:\\a\\.\\b',
    '\\\\wsl.localhost\\Ubuntu\\home\\..\\etc',
    '\\\\wsl.localhost\\Ubuntu\\.',
    'E:\\a<b',
    'E:\\dir\\file.png:stream',
  ])('rejects %s', (input) => {
    expect(() => pathPairFromWindows(input)).toThrow(RangeError);
    expect(WindowsAbsolutePathSchema.safeParse(input).success).toBe(false);
  });

  it('keeps dots inside a name and the drive colon', () => {
    expect(pathPairFromWindows('E:\\a.b\\..c\\d..').win).toBe('E:\\a.b\\..c\\d..');
  });
});

describe('pathPairFromWsl', () => {
  it.each([
    ['/mnt/e/MyStudio/data', 'E:\\MyStudio\\data', '/mnt/e/MyStudio/data'],
    ['/mnt/c', 'C:\\', '/mnt/c'],
    ['/home/me/x y', `\\\\wsl.localhost\\${DISTRO}\\home\\me\\x y`, '/home/me/x y'],
    ['/mnt/wsl/x', `\\\\wsl.localhost\\${DISTRO}\\mnt\\wsl\\x`, '/mnt/wsl/x'],
    ['/', `\\\\wsl.localhost\\${DISTRO}`, '/'],
  ])('%s', (input, win, wsl) => {
    expect(pathPairFromWsl(input, DISTRO)).toEqual({ win, wsl });
  });

  it('rejects a relative path', () => {
    expect(() => pathPairFromWsl('data/x', DISTRO)).toThrow(RangeError);
  });

  it.each(['/mnt/e/a/../b', '/home/me/./x', '/mnt/e/a:b'])('rejects %s', (input) => {
    expect(() => pathPairFromWsl(input, DISTRO)).toThrow(RangeError);
  });

  it.each(['', 'Ubuntu\\x'])('rejects the distro "%s" for the UNC form', (distro) => {
    expect(() => pathPairFromWsl('/home/me', distro)).toThrow(RangeError);
  });

  it('needs no distro for a drive path', () => {
    expect(pathPairFromWsl('/mnt/e/x', '').win).toBe('E:\\x');
  });

  it.each(['/mnt/e/a b/Кадр.png', '/home/me/x'])('round-trips %s', (input) => {
    const pair = pathPairFromWsl(input, DISTRO);
    expect(pathPairFromWindows(pair.win)).toEqual(pair);
    expect(PathPairSchema.parse(pair)).toEqual(pair);
  });
});

const onDrive = { cwd: 'E:\\MyStudio\\apps', distro: 'Ubuntu' };
const onLinux = { cwd: '\\\\wsl.localhost\\Ubuntu\\home\\me\\work dir', distro: 'Ubuntu' };

describe('resolvePathArg', () => {
  it('resolves a relative path against a drive cwd', () => {
    expect(resolvePathArg('./x.png', onDrive)).toEqual({
      win: 'E:\\MyStudio\\apps\\x.png',
      wsl: '/mnt/e/MyStudio/apps/x.png',
    });
    expect(resolvePathArg('../out/x.png', onDrive).win).toBe('E:\\MyStudio\\out\\x.png');
  });

  it('keeps spaces and Cyrillic', () => {
    const folder = 'пробна тека';
    const file = 'кадр 1.png';
    const context = { cwd: `E:\\MyStudio\\.cache\\tmp\\${folder}`, distro: 'Ubuntu' };
    expect(resolvePathArg(file, context)).toEqual({
      win: `E:\\MyStudio\\.cache\\tmp\\${folder}\\${file}`,
      wsl: `/mnt/e/MyStudio/.cache/tmp/${folder}/${file}`,
    });
  });

  it('resolves against a Linux-FS cwd into the UNC form', () => {
    expect(resolvePathArg('./x.png', onLinux)).toEqual({
      win: '\\\\wsl.localhost\\Ubuntu\\home\\me\\work dir\\x.png',
      wsl: '/home/me/work dir/x.png',
    });
  });

  it('accepts the wsl$ UNC cwd as well', () => {
    const context = { cwd: '\\\\wsl$\\Ubuntu\\home\\me', distro: 'Ubuntu' };
    expect(resolvePathArg('x.png', context).win).toBe('\\\\wsl.localhost\\Ubuntu\\home\\me\\x.png');
  });

  it('reads absolute WSL paths, normalising . and ..', () => {
    expect(resolvePathArg('/mnt/e/a/../b/./x.png', onDrive)).toEqual({
      win: 'E:\\b\\x.png',
      wsl: '/mnt/e/b/x.png',
    });
    expect(resolvePathArg('/home/me/x.png', onDrive).win).toBe(
      '\\\\wsl.localhost\\Ubuntu\\home\\me\\x.png',
    );
  });

  it('reads Windows absolute paths whatever the cwd', () => {
    expect(resolvePathArg('F:/data/x.png', onLinux)).toEqual({
      win: 'F:\\data\\x.png',
      wsl: '/mnt/f/data/x.png',
    });
  });

  it('needs the distro only for a Linux path', () => {
    const plain = { cwd: 'E:\\MyStudio', distro: undefined };
    expect(resolvePathArg('/mnt/e/x.png', plain).win).toBe('E:\\x.png');
    expect(() => resolvePathArg('/home/me/x.png', plain)).toThrow(/WSL_DISTRO_NAME/);
  });

  it('reads a Git Bash drive path (/e/…) when no distro is known', () => {
    const plain = { cwd: 'E:\\MyStudio', distro: undefined };
    expect(resolvePathArg('/e/Studio/x/../s.png', plain)).toEqual({
      win: 'E:\\Studio\\s.png',
      wsl: '/mnt/e/Studio/s.png',
    });
    expect(resolvePathArg('/c', plain).win).toBe('C:\\');
  });

  it('rejects paths with no WSL form', () => {
    expect(() => resolvePathArg('', onDrive)).toThrow(RangeError);
    expect(() => resolvePathArg('\\\\server\\share\\x.png', onDrive)).toThrow(RangeError);
    expect(() => resolvePathArg('//server/share/x.png', onDrive)).toThrow(RangeError);
    expect(() => resolvePathArg('a?b.png', onDrive)).toThrow(RangeError);
  });
});

const DRIVE_CWD_OTHER = { cwd: 'F:\\data', distro: 'Ubuntu' };
const UNC_DRIVE_ROOT = { cwd: 'E:\\', distro: 'Ubuntu' };
const UNC_SHARE_ROOT = { cwd: '\\\\wsl.localhost\\Ubuntu\\', distro: 'Ubuntu' };

/** Today's results for the edge cases of a typed path: `null` is a refusal (a `RangeError`). */
describe('resolvePathArg: pinned edge cases', () => {
  it.each([
    [
      'drive-relative, cwd on the same drive',
      'E:foo',
      onDrive,
      { win: 'E:\\MyStudio\\apps\\foo', wsl: '/mnt/e/MyStudio/apps/foo' },
    ],
    [
      'drive-relative, cwd on another drive',
      'E:foo',
      DRIVE_CWD_OTHER,
      { win: 'E:\\foo', wsl: '/mnt/e/foo' },
    ],
    ['root-relative, drive cwd', '\\foo', onDrive, { win: 'E:\\foo', wsl: '/mnt/e/foo' }],
    [
      'root-relative, UNC cwd',
      '\\foo',
      onLinux,
      { win: '\\\\wsl.localhost\\Ubuntu\\foo', wsl: '/foo' },
    ],
    ['.. above a drive root', '..', UNC_DRIVE_ROOT, { win: 'E:\\', wsl: '/mnt/e' }],
    ['.. above a UNC root', '..', UNC_SHARE_ROOT, { win: '\\\\wsl.localhost\\Ubuntu', wsl: '/' }],
    ['// is refused', '//foo', onDrive, null],
    [
      'a doubled backslash after the host is refused',
      '\\\\wsl.localhost\\\\Ubuntu\\x',
      onDrive,
      null,
    ],
  ])('%s: %s', (_label, input, context, expected) => {
    if (expected === null) {
      expect(() => resolvePathArg(input, context)).toThrow(RangeError);
    } else {
      expect(resolvePathArg(input, context)).toEqual(expected);
    }
  });
});
