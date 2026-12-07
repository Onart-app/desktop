import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { readEngineInstall } from '../engine-install.ts';
import { clearEngineHome, removeEngineBuild } from './clear-home.ts';
import { FAKE_PACK_NAME } from './fake-archive.ts';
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

describe('the engine at a new folder', () => {
  it('is rebuilt from the package cache, and the old home is cleared by its list but for his files', async () => {
    await installEngine(fakeInstall(box).options);
    const moved = join(box.root, 'moved', 'comfy');
    // the rebuild at the target: the venv is made there by uv from the same cache, never copied from the old home
    const rebuild = fakeInstall(box, {}, { home: moved });
    await installEngine(rebuild.options);
    expect(rebuild.machine.calls.map((call) => call.key)).toContain('uv venv');

    const kept = join(box.home, 'ComfyUI', 'output', 'mine.png');
    mkdirSync(join(kept, '..'), { recursive: true });
    writeFileSync(kept, 'picture');
    const stayed = await clearEngineHome(box.home, box.resources);

    expect(stayed).toBe(1);
    expect(existsSync(kept)).toBe(true);
    expect(existsSync(join(box.home, '.venv'))).toBe(false);
    expect(existsSync(join(box.home, 'install.json'))).toBe(false);
    expect((await readEngineInstall(moved)).home).toBe(moved);
  });

  it('deletes only what the install shipped and fetched: his pictures and his own node pack stay', async () => {
    await installEngine(fakeInstall(box).options);
    // the repo's resources folder is itself an installed home: its pictures are not shipped files
    const picture = join('ComfyUI', 'output', 'ComfyUI_00001_.png');
    for (const root of [box.resources, box.home]) {
      mkdirSync(join(root, picture, '..'), { recursive: true });
      writeFileSync(join(root, picture), 'picture');
    }
    const hisPack = join(box.home, 'custom_nodes', 'his-pack', '__init__.py');
    mkdirSync(join(hisPack, '..'), { recursive: true });
    writeFileSync(hisPack, '# his nodes');

    const stayed = await clearEngineHome(box.home, box.resources);

    expect(existsSync(join(box.home, picture))).toBe(true);
    expect(existsSync(hisPack)).toBe(true);
    expect(stayed).toBe(2);
    expect(existsSync(join(box.home, 'custom_nodes', FAKE_PACK_NAME))).toBe(false);
    expect(existsSync(join(box.home, 'custom_nodes', 'onart_ops'))).toBe(false);
    expect(existsSync(join(box.home, 'launch.py'))).toBe(false);
  });

  it('takes from ComfyUI only the files it unpacked and its bytecode: what he put there or changed stays', async () => {
    await installEngine(fakeInstall(box).options);
    const checkout = join(box.home, 'ComfyUI');
    const hisModel = join(checkout, 'models', 'checkpoints', 'his.safetensors');
    mkdirSync(join(hisModel, '..'), { recursive: true });
    writeFileSync(hisModel, 'weights');
    writeFileSync(join(checkout, 'comfy', 'model.py'), '# his edit\n');
    const bytecode = join(checkout, 'comfy', '__pycache__', 'model.cpython-312.pyc');
    mkdirSync(join(bytecode, '..'), { recursive: true });
    writeFileSync(bytecode, 'bytecode');

    const stayed = await clearEngineHome(box.home, box.resources);

    expect(existsSync(hisModel)).toBe(true);
    expect(existsSync(join(checkout, 'comfy', 'model.py'))).toBe(true);
    expect(existsSync(join(checkout, 'main.py'))).toBe(false);
    expect(existsSync(bytecode)).toBe(false);
    expect(stayed).toBe(2);
  });
});

describe('removing an old engine build', () => {
  it('takes the whole folder when nothing of his is in it', async () => {
    await installEngine(fakeInstall(box).options);

    const left = await removeEngineBuild(box.home, box.resources);

    expect(left).toEqual({ files: 0, bytes: 0 });
    expect(existsSync(box.home)).toBe(false);
  });

  it('keeps a file he added and the folder around it, and reports them', async () => {
    await installEngine(fakeInstall(box).options);
    const hisPack = join(box.home, 'custom_nodes', 'his-pack', '__init__.py');
    mkdirSync(join(hisPack, '..'), { recursive: true });
    writeFileSync(hisPack, '# his nodes');

    const left = await removeEngineBuild(box.home, box.resources);

    expect(left).toEqual({ files: 1, bytes: '# his nodes'.length });
    expect(existsSync(hisPack)).toBe(true);
    expect(existsSync(join(box.home, 'install.json'))).toBe(false);
  });

  it('deletes nothing in a folder with no install record', async () => {
    const hand = join(box.home, 'notes', 'mine.txt');
    mkdirSync(join(hand, '..'), { recursive: true });
    writeFileSync(hand, 'mine');

    expect(await removeEngineBuild(box.home, box.resources)).toBeUndefined();
    expect(existsSync(hand)).toBe(true);
  });
});
