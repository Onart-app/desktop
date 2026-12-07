import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { loadConfig } from './config.ts';
import { engineModelFolders, makeWriteEngineModelPaths } from './engine-model-paths.ts';
import { loraFolders } from './model-roots.ts';
import { runtimeLayout } from './runtime-layout.ts';
import { buildSettings } from './settings.ts';

import type { StudioConfig } from './config.ts';
import type { EventBus } from '@onart/core';

const dirs: string[] = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const configWith = (models: string, dropFolder?: string): StudioConfig =>
  ({ paths: { models }, loras: { dropFolder } }) as unknown as StudioConfig;

describe('the engine model paths', () => {
  it('lists the folders the LoRA catalog scans', () => {
    const config = configWith('D:\\models', 'E:\\drop');
    const { roots, extraLoraFolders } = engineModelFolders(config);
    const fromYaml = [...roots.map((root) => join(root, 'loras')), ...extraLoraFolders];
    expect(fromYaml).toEqual(loraFolders(config));
    expect(roots).toEqual(['D:\\models']);
    expect(extraLoraFolders).toEqual(['E:\\drop']);
  });

  it('holds one model root and no other program’s folder, and follows paths.models from the next engine start', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'model-paths-'));
    dirs.push(dir);
    const file = join(dir, 'extra_model_paths.yaml');
    let config = configWith('D:\\first');
    const beforeStart = makeWriteEngineModelPaths(file, 'E:\\nodes', () => config);

    await beforeStart();
    const first = await readFile(file, 'utf8');
    expect(first).toContain("base_path: 'D:\\first'");
    expect(first.match(/base_path:/g)).toHaveLength(1);
    expect(first).not.toMatch(/ComfyUI/);

    config = configWith('D:\\chosen');
    await beforeStart();
    const text = await readFile(file, 'utf8');
    expect(text).toContain("base_path: 'D:\\chosen'");
    expect(text).not.toContain('D:\\first');
  });

  it('follows a hand edit of config.json once the studio takes it up (its next settings change), and a retired modelDirs adds no folder', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'model-paths-'));
    dirs.push(dir);
    const configFile = join(dir, 'config.json');
    await writeFile(
      configFile,
      JSON.stringify({ paths: { models: 'D:\\first' }, modelDirs: ['X:\\other'] }),
    );
    const settings = buildSettings(
      await loadConfig({ dataDir: dir, port: 0 }),
      { publish: vi.fn() } as unknown as EventBus,
      { layout: runtimeLayout() },
    );
    const file = join(dir, 'extra_model_paths.yaml');
    const beforeStart = makeWriteEngineModelPaths(file, 'E:\\nodes', settings.config);

    await beforeStart();
    const first = await readFile(file, 'utf8');
    expect(first).toContain("base_path: 'D:\\first'");
    expect(first).not.toContain('X:\\other');

    await writeFile(configFile, JSON.stringify({ paths: { models: 'D:\\edited' } }));
    await settings.set({ llm: { model: 'm' } });
    await beforeStart();
    expect(await readFile(file, 'utf8')).toContain("base_path: 'D:\\edited'");
  });
});
