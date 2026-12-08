import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { INSTALL_FOLDERS_FILE } from '@onart/contracts';

import { loadConfig } from './config.ts';
import { catalogRoots } from './model-roots.ts';
import { loadProductionConfig } from './production-config.ts';
import { runtimeLayout } from './runtime-layout.ts';
import { memorySettingsOf } from './settings-memory.ts';

let dataDir = '';
beforeEach(() => {
  dataDir = mkdtempSync(join(tmpdir(), 'production-config-'));
});
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe('the model folders of a studio', () => {
  it("the user's studio reads the layout's models home alone; any other loaded config keeps its models in its data dir", async () => {
    const lead = await loadProductionConfig(['--data-dir', dataDir], runtimeLayout());
    expect(catalogRoots(lead).map((root) => root.path)).toEqual([
      runtimeLayout().modelsHome(dataDir),
    ]);

    const test = await loadConfig({ dataDir, port: 0 });
    expect(catalogRoots(test).map((root) => root.path)).toEqual([join(dataDir, 'models')]);
  });
});

describe('a fresh install', () => {
  const autoLoadOf = async (argv: string[]) =>
    memorySettingsOf(await loadProductionConfig(argv, runtimeLayout())).autoLoad;

  it('starts on «Автоматично» when there is no config.json, and never touches one that exists', async () => {
    expect(await autoLoadOf(['--data-dir', dataDir])).toEqual({
      diffusion: true,
      llm: true,
      aux: true,
    });

    // the user turns it off: the file says so, and the next start keeps it
    writeFileSync(join(dataDir, 'config.json'), JSON.stringify({ memory: { autoLoad: {} } }));
    expect(await autoLoadOf(['--data-dir', dataDir])).toEqual({
      diffusion: false,
      llm: false,
      aux: false,
    });
  });

  it('leaves the folder of a studio on a pinned port bare', async () => {
    expect(await autoLoadOf(['--data-dir', dataDir, '--port', '0'])).toEqual({
      diffusion: false,
      llm: false,
      aux: false,
    });
    expect(existsSync(join(dataDir, 'config.json'))).toBe(false);
  });
});

describe('a fresh install in a root layout', () => {
  const install = (): string => join(dataDir, 'install');
  const galleryOf = async (data: string) => {
    mkdirSync(data, { recursive: true });
    const packaged = {
      ...runtimeLayout(),
      mode: 'packaged' as const,
      root: join(install(), 'resources'),
    };
    return (await loadProductionConfig(['--data-dir', data], packaged)).paths.gallery;
  };

  it('puts the gallery in the root’s projects folder, and leaves a config that exists and an earlier install’s data folder alone', async () => {
    const root = join(dataDir, 'Onart');
    expect(await galleryOf(join(root, 'data'))).toBe(join(root, 'projects'));

    // the file now exists: a later start never rewrites its paths
    writeFileSync(join(root, 'data', 'config.json'), JSON.stringify({ paths: {} }));
    expect(await galleryOf(join(root, 'data'))).toBeUndefined();

    expect(await galleryOf(join(install(), 'data'))).toBeUndefined();
    expect(await galleryOf(join(dataDir, 'Elsewhere'))).toBeUndefined();
  });

  it('seeds the engine and the models under the folder the installer handed over, once, and deletes the handoff', async () => {
    const onart = join(dataDir, 'My Onart');
    const heavy = join(dataDir, 'heavy');
    const resources = join(onart, 'app', 'resources');
    const handoff = join(resources, INSTALL_FOLDERS_FILE);
    mkdirSync(resources, { recursive: true });
    const packaged = { ...runtimeLayout(), mode: 'packaged' as const, root: resources };
    const start = async () =>
      (await loadProductionConfig(['--data-dir', join(onart, 'data')], packaged)).paths;

    // with the byte order mark a hand-saved file starts with
    writeFileSync(handoff, `${String.fromCharCode(0xfeff)}${JSON.stringify({ onart, heavy })}`);
    expect(await start()).toMatchObject({
      gallery: join(onart, 'projects'),
      engine: join(heavy, 'engines', 'comfy'),
      models: join(heavy, 'models'),
    });
    expect(existsSync(handoff)).toBe(false);

    // a handoff met by a studio that already has its config (an earlier data folder) changes nothing and goes too
    writeFileSync(handoff, JSON.stringify({ onart, heavy: join(dataDir, 'other') }));
    expect((await start()).engine).toBe(join(heavy, 'engines', 'comfy'));
    expect(existsSync(handoff)).toBe(false);
  });

  it('seeds nothing from a handoff of another Onart folder or one that will not parse, and deletes it', async () => {
    const onart = join(dataDir, 'Onart');
    const resources = join(onart, 'app', 'resources');
    const handoff = join(resources, INSTALL_FOLDERS_FILE);
    mkdirSync(resources, { recursive: true });
    const packaged = { ...runtimeLayout(), mode: 'packaged' as const, root: resources };
    for (const text of [JSON.stringify({ onart: join(dataDir, 'Else'), heavy: dataDir }), '{']) {
      rmSync(join(onart, 'data'), { recursive: true, force: true });
      writeFileSync(handoff, text);
      const paths = (await loadProductionConfig(['--data-dir', join(onart, 'data')], packaged))
        .paths;
      expect(paths.engine).toBeUndefined();
      expect(paths.models).toBeUndefined();
      expect(existsSync(handoff)).toBe(false);
    }
  });

  it('writes no gallery in the repo layout', async () => {
    const data = join(dataDir, 'Onart', 'data');
    mkdirSync(data, { recursive: true });
    expect(
      (await loadProductionConfig(['--data-dir', data], runtimeLayout())).paths.gallery,
    ).toBeUndefined();
  });
});
