import { isAbsolute, join, relative } from 'node:path';

import { describe, expect, it } from 'vitest';

import { applyShellPaths, shellPaths } from './paths.ts';
import { fakeApp } from './testing/fakes.ts';

const DATA = join('E:\\', 'scratch', 'data');

describe('shellPaths', () => {
  it('puts the four Electron folders under <dataDir>/shell', () => {
    const paths = shellPaths(DATA);
    expect(Object.keys(paths).sort()).toEqual(['crashDumps', 'logs', 'sessionData', 'userData']);
    for (const path of Object.values(paths)) {
      const inside = relative(join(DATA, 'shell'), path);
      expect(inside.startsWith('..') || isAbsolute(inside)).toBe(false);
      expect(inside).not.toBe('');
    }
  });

  it('gives each folder its own place', () => {
    expect(new Set(Object.values(shellPaths(DATA))).size).toBe(4);
  });
});

describe('applyShellPaths', () => {
  it('sets all four paths', () => {
    const app = fakeApp();
    applyShellPaths(app, shellPaths(DATA));
    expect([...app.paths.entries()].sort()).toEqual(Object.entries(shellPaths(DATA)).sort());
  });
});
