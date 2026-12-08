import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { OWNED_FOLDER_FILE } from '../../files/owned-folder.ts';
import { readEngineInstall } from '../engine-install.ts';

import { makeSandbox, writeFakeEngineHome } from './fake-machine.ts';
import { relocateBuild } from './relocate.ts';

import type { Sandbox } from './fake-machine.ts';

let box: Sandbox;
beforeEach(() => {
  box = makeSandbox();
});
afterEach(async () => {
  await box.cleanup();
});

describe('relocateBuild', () => {
  it('moves a finished build into the engines folder, where it reads installed and its venv starts its own Python', async () => {
    const from = join(box.root, 'onart', 'comfy-v0.44.2-6203a06e');
    const to = join(box.root, 'onart', 'engines', 'comfy-v0.44.2-6203a06e');
    await writeFakeEngineHome(from);
    const venv = join('.venv', 'pyvenv.cfg');
    writeFileSync(
      join(from, venv),
      `home = ${join(from, 'python', 'cpython-3.12')}\nversion_info = 3.12.13\n`,
    );

    await relocateBuild(from, to);

    expect(existsSync(from)).toBe(false);
    expect(existsSync(join(box.root, 'onart', 'engines', OWNED_FOLDER_FILE))).toBe(true);
    expect(existsSync(join(box.root, 'onart', OWNED_FOLDER_FILE))).toBe(false);
    expect((await readEngineInstall(to)).home).toBe(to);
    expect(readFileSync(join(to, venv), 'utf8')).toBe(
      `home = ${join(to, 'python', 'cpython-3.12')}\nversion_info = 3.12.13\n`,
    );
  });

  it('moves nothing to another drive', async () => {
    await expect(
      relocateBuild('D:\\studio\\comfy-v1', 'F:\\Studio\\engines\\comfy-v1'),
    ).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });
});
