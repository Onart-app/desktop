import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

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

  it('writes no gallery in the repo layout', async () => {
    const data = join(dataDir, 'Onart', 'data');
    mkdirSync(data, { recursive: true });
    expect(
      (await loadProductionConfig(['--data-dir', data], runtimeLayout())).paths.gallery,
    ).toBeUndefined();
  });
});
