import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fakeInstall, makeSandbox } from './fake-machine.ts';
import { installEngine } from './install-engine.ts';
import { PYTHON_VERSION } from './pins.ts';
import { VC_RUNTIME_FILES } from './vc-runtime.ts';

import type { Sandbox } from './fake-machine.ts';

let box: Sandbox;
beforeEach(() => {
  box = makeSandbox();
});
afterEach(async () => {
  await box.cleanup();
});

const PYTHON_DIR = (): string =>
  join(box.home, 'python', `cpython-${PYTHON_VERSION}-windows-x86_64-none`);

/** A folder of the three bundled files, and a system folder that holds the runtime or not. */
const folders = (systemHasRuntime: boolean): { vcDir: string; systemDir: string } => {
  const vcDir = join(box.root, 'bundled-vc');
  const systemDir = join(box.root, 'system32');
  mkdirSync(vcDir, { recursive: true });
  mkdirSync(systemDir, { recursive: true });
  for (const name of VC_RUNTIME_FILES) writeFileSync(join(vcDir, name), `bundled ${name}`);
  if (systemHasRuntime) writeFileSync(join(systemDir, 'msvcp140.dll'), 'the PC own');
  return { vcDir, systemDir };
};

const record = (): { files: string[] } =>
  JSON.parse(readFileSync(join(box.home, 'install.json'), 'utf8')) as { files: string[] };

describe('installEngine: the Visual C++ runtime beside the base Python', () => {
  it('copies the three DLLs beside the base Python before the torch step when System32 lacks them', async () => {
    const { vcDir, systemDir } = folders(false);
    const { events, options } = fakeInstall(box, {}, { vcDir, systemDir });
    await installEngine(options);
    expect(readdirSync(PYTHON_DIR()).sort()).toEqual([...VC_RUNTIME_FILES].sort());
    // the copy is noted by the python step, which ends before the torch step starts
    const copied = events.findIndex(
      (event) => event.step === 'python' && (event.line ?? '').includes('copied'),
    );
    const torch = events.findIndex((event) => event.step === 'torch');
    expect(copied).toBeGreaterThan(-1);
    expect(copied).toBeLessThan(torch);
    // the files are in the install's file list, so a move or a delete of the engine takes them
    for (const name of VC_RUNTIME_FILES) {
      const listed = `python/cpython-${PYTHON_VERSION}-windows-x86_64-none/${name}`;
      expect(record().files).toContain(listed);
    }
  });

  it('copies nothing when System32 holds the runtime', async () => {
    const { vcDir, systemDir } = folders(true);
    const { options } = fakeInstall(box, {}, { vcDir, systemDir });
    await installEngine(options);
    expect(readdirSync(PYTHON_DIR())).toEqual([]);
    expect(readFileSync(join(systemDir, 'msvcp140.dll'), 'utf8')).toBe('the PC own');
    expect(record().files.some((file) => file.endsWith('.dll'))).toBe(false);
  });

  it('never overwrites a file System32 or the Python folder already holds', async () => {
    const { vcDir, systemDir } = folders(false);
    const first = fakeInstall(box, {}, { vcDir, systemDir });
    await installEngine(first.options);
    writeFileSync(join(PYTHON_DIR(), 'vcruntime140.dll'), 'hand placed');
    writeFileSync(join(vcDir, 'vcruntime140.dll'), 'changed in the bundle');
    const again = fakeInstall(box, {}, { vcDir, systemDir });
    await installEngine(again.options);
    expect(readFileSync(join(PYTHON_DIR(), 'vcruntime140.dll'), 'utf8')).toBe('hand placed');
    expect(readdirSync(systemDir)).toEqual([]);
  });

  it('notes «runtime not bundled» and goes on in a dev run', async () => {
    const { systemDir } = folders(false);
    const { events, options } = fakeInstall(box, {}, { systemDir });
    await installEngine(options);
    expect(existsSync(join(box.home, 'install.json'))).toBe(true);
    expect(
      events.some(
        (event) => event.step === 'python' && (event.line ?? '').includes('runtime not bundled'),
      ),
    ).toBe(true);
    expect(statSync(PYTHON_DIR()).isDirectory()).toBe(true);
    expect(readdirSync(PYTHON_DIR())).toEqual([]);
  });
});
