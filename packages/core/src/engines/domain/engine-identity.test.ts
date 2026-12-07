import { describe, expect, it } from 'vitest';

import { isOwnEngineProcess } from './engine-identity.ts';

import type { EngineIdentity } from './engine-identity.ts';
import type { ProcessFacts } from '../../processes/index.ts';

const identity: EngineIdentity = {
  home: 'E:\\MyStudio\\engines\\comfy',
  dataDir: 'E:\\MyStudio\\data',
};

const launcher: ProcessFacts = {
  pid: 100,
  parentPid: 50,
  exePath: 'E:\\MyStudio\\engines\\comfy\\.venv\\Scripts\\python.exe',
  commandLine:
    '"E:\\MyStudio\\engines\\comfy\\.venv\\Scripts\\python.exe" E:\\MyStudio\\engines\\comfy\\launch.py --comfy-dir E:\\MyStudio\\engines\\comfy\\ComfyUI --data-dir E:\\MyStudio\\data --model-paths x.yaml --port 9241',
  startedAt: '2026-10-16T10:00:00.000Z',
};

describe('isOwnEngineProcess', () => {
  it('accepts our launcher and our interpreter', () => {
    expect(isOwnEngineProcess(launcher, identity)).toBe(true);
    const interpreter = {
      ...launcher,
      pid: 101,
      exePath: 'E:\\MyStudio\\engines\\comfy\\python\\cpython-3.12.13\\python.exe',
    };
    expect(isOwnEngineProcess(interpreter, identity)).toBe(true);
  });

  it('accepts --data-dir=<dir> and a trailing backslash', () => {
    const commandLine = `${launcher.exePath ?? ''} launch.py --data-dir="E:\\MyStudio\\data\\\\"`;
    expect(isOwnEngineProcess({ ...launcher, commandLine }, identity)).toBe(true);
  });

  it('refuses a foreign exe, another data dir, no launch.py, or hidden facts', () => {
    const desktop = { ...launcher, exePath: 'C:\\Users\\me\\AppData\\Comfy\\python.exe' };
    expect(isOwnEngineProcess(desktop, identity)).toBe(false);
    const other = {
      ...launcher,
      commandLine: (launcher.commandLine ?? '').replace('data ', 'data2 '),
    };
    expect(isOwnEngineProcess(other, identity)).toBe(false);
    const noLaunch = {
      ...launcher,
      commandLine: 'python.exe main.py --data-dir E:\\MyStudio\\data',
    };
    expect(isOwnEngineProcess(noLaunch, identity)).toBe(false);
    expect(isOwnEngineProcess({ ...launcher, exePath: null }, identity)).toBe(false);
    expect(isOwnEngineProcess({ ...launcher, commandLine: null }, identity)).toBe(false);
  });
});
