import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  ENGINES_ROOT_RECORD_FILE,
  listSharingConfigs,
  MODELS_ROOT_RECORD_FILE,
  registerSharingConfig,
} from '@onart/infra';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadConfig } from './config.ts';
import { detectRuntimeLayout } from './runtime-layout.ts';
import { registerEngineRoot, registerModelsRoot, unlistLeftRoots } from './shared-engines.ts';

let base: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'server-models-root-'));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

describe('the models folder’s record of the copies that use it', () => {
  it('lists the studio’s config in the models folder it uses, its own or the one it names, and makes no folder that is not there', async () => {
    const own = join(base, 'models');
    const named = join(base, 'shared-models');
    const data = join(base, 'data');
    const config = join(data, 'config.json');
    mkdirSync(data);
    writeFileSync(config, '{}');
    const studio = () => loadConfig({ dataDir: data, port: 0, modelsHome: own });

    await registerModelsRoot(await studio());
    expect(existsSync(own)).toBe(false);

    mkdirSync(own);
    await registerModelsRoot(await studio());
    expect(await listSharingConfigs(own, MODELS_ROOT_RECORD_FILE)).toEqual([config]);

    mkdirSync(named);
    writeFileSync(config, JSON.stringify({ paths: { models: named } }));
    await registerModelsRoot(await studio());
    expect(await listSharingConfigs(named, MODELS_ROOT_RECORD_FILE)).toEqual([config]);
  });

  it('writes no record into a read-only folder: one on the guarded drive, or another program’s library', async () => {
    const data = join(base, 'data');
    const folder = join(base, 'models');
    mkdirSync(data);
    mkdirSync(folder);
    writeFileSync(join(data, 'config.json'), '{}');
    const config = await loadConfig({ dataDir: data, port: 0, modelsHome: folder });

    await registerModelsRoot({ ...config, guardedDrive: base });
    expect(existsSync(join(folder, MODELS_ROOT_RECORD_FILE))).toBe(false);

    // Comfy Desktop's folder is looked for under a home of the test's own: never the user's
    vi.stubEnv('USERPROFILE', base);
    vi.stubEnv('HOME', base);
    const desktop = join(base, 'Documents', 'ComfyUI', 'models');
    mkdirSync(desktop, { recursive: true });
    await registerModelsRoot({ ...config, paths: { ...config.paths, models: desktop } });
    expect(existsSync(join(desktop, MODELS_ROOT_RECORD_FILE))).toBe(false);
  });
});

describe('the engines’ record of the copies that use the root', () => {
  it('lists a copy that runs on its default engine folder, in the installed app; a repo checkout with none named lists nothing', async () => {
    const data = join(base, 'data');
    const engines = join(base, 'engine');
    mkdirSync(data);
    mkdirSync(engines);
    writeFileSync(join(data, 'config.json'), '{}');
    const config = await loadConfig({ dataDir: data, port: 0 });
    const layout = { ...detectRuntimeLayout(), enginesDir: () => engines };

    await registerEngineRoot(config, { ...layout, mode: 'dev' });
    expect(existsSync(join(engines, ENGINES_ROOT_RECORD_FILE))).toBe(false);

    await registerEngineRoot(config, { ...layout, mode: 'packaged' });
    expect(await listSharingConfigs(engines)).toEqual([join(data, 'config.json')]);
  });

  it('takes the studio out of the records of the engines’ root it left, and keeps the other copy listed', async () => {
    const data = join(base, 'data');
    const other = join(base, 'Onart-dev', 'data', 'config.json');
    mkdirSync(data);
    mkdirSync(join(base, 'Onart-dev', 'data'), { recursive: true });
    writeFileSync(join(data, 'config.json'), '{}');
    writeFileSync(other, '{}');
    const config = await loadConfig({ dataDir: data, port: 0 });
    const layout = { ...detectRuntimeLayout(), mode: 'packaged' as const };
    const home = (root: string) => join(base, root, 'comfy');
    const at = (root: string) => ({ ...config, paths: { ...config.paths, engine: home(root) } });
    mkdirSync(home('E'), { recursive: true });
    await registerEngineRoot(at('E'), layout);
    await registerSharingConfig(join(base, 'E'), other);

    await unlistLeftRoots(at('E'), at('F'), layout);
    expect(await listSharingConfigs(join(base, 'E'))).toEqual([other]);
  });
});
