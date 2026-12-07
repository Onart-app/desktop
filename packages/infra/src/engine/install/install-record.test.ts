import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fakeInstall, makeSandbox } from './fake-machine.ts';
import { installEngine } from './install-engine.ts';

import type { Sandbox } from './fake-machine.ts';

let box: Sandbox;
beforeEach(() => {
  box = makeSandbox();
});
afterEach(async () => {
  await box.cleanup();
});

describe('installEngine: what it records and how it fails', () => {
  it('writes the list of what it put in the home, and each entry is there', async () => {
    await installEngine(fakeInstall(box).options);
    const record = JSON.parse(readFileSync(join(box.home, 'install.json'), 'utf8')) as {
      files: string[];
    };

    expect(record.files).toEqual(
      expect.arrayContaining([
        'launch.py',
        'ComfyUI/main.py',
        '.venv/Scripts/python.exe',
        '.venv/pyvenv.cfg',
        'custom_nodes/onart_ops/__init__.py',
      ]),
    );
    expect(record.files.some((file) => file.startsWith('python/cpython-'))).toBe(true);
    for (const file of record.files) {
      expect(existsSync(join(box.home, file)), file).toBe(true);
    }
  });

  it('names the cause of a failure it knows: a download that did not finish, a runtime that is missing', async () => {
    const download = fakeInstall(box, {
      failing: { 'uv python install': 2 },
      failureOutput: { 'uv python install': 'error: error sending request for url (https://x)' },
    });
    await expect(installEngine(download.options)).rejects.toMatchObject({
      details: { step: 'python', why: 'network' },
    });

    const runtime = fakeInstall(
      box,
      {
        failing: { 'python -I': 1 },
        failureOutput: { 'python -I': 'ImportError: DLL load failed' },
      },
      { home: join(box.root, 'engine-2') },
    );
    await expect(installEngine(runtime.options)).rejects.toMatchObject({
      details: { step: 'torch', why: 'runtime-missing' },
    });
  });
});
