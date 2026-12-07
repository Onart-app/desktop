import { describe, expect, it } from 'vitest';

import { isSameProcess, normalizePath, sameFolder } from './process-identity.ts';

const recorded = {
  pid: 100,
  startedAt: '2026-10-16T10:00:00.000Z',
  exePath: 'E:\\MyStudio\\engines\\comfy\\.venv\\Scripts\\python.exe',
};

describe('normalizePath', () => {
  it('reads either slash, ignores case and a trailing backslash', () => {
    expect(normalizePath('E:/Image/Gen\\')).toBe('e:\\image\\gen');
  });
});

describe('sameFolder', () => {
  it('names one place however it is spelled, and not a folder that only starts like it', () => {
    expect(sameFolder('e:/Out/', 'E:\\out')).toBe(true);
    expect(sameFolder('E:\\out', 'E:\\outer')).toBe(false);
  });
});

describe('isSameProcess', () => {
  it('needs the same PID, start time and exe', () => {
    expect(isSameProcess({ ...recorded, exePath: recorded.exePath.toUpperCase() }, recorded)).toBe(
      true,
    );
    expect(isSameProcess({ ...recorded, startedAt: '2026-10-16T10:00:01.000Z' }, recorded)).toBe(
      false,
    );
    expect(isSameProcess({ ...recorded, pid: 101 }, recorded)).toBe(false);
    expect(isSameProcess({ ...recorded, exePath: null }, recorded)).toBe(false);
  });

  it('reads the exe path with either slash', () => {
    const slashed = recorded.exePath.replaceAll('\\', '/');
    expect(isSameProcess({ ...recorded, exePath: slashed }, recorded)).toBe(true);
  });

  it('compares the start as an instant, not as text', () => {
    expect(isSameProcess({ ...recorded, startedAt: '2026-10-16T10:00:00Z' }, recorded)).toBe(true);
    const unparsed = { ...recorded, startedAt: 'not a time' };
    expect(isSameProcess(unparsed, { ...unparsed })).toBe(true);
    expect(isSameProcess(unparsed, recorded)).toBe(false);
  });
});
