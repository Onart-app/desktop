/**
 * The app's own engine and models folders as the folder checks see them: the
 * default models folder is a model root for as long as `paths.models` is unset, so no gallery,
 * engine or project may lie in it or hold it, and it stops being one once the user names another.
 * Pure: a fake packaged layout over temp names, nothing is created and no studio is started.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { loadConfig } from './config.ts';
import { engineHomeOf } from './engine-home.ts';
import { catalogRoots, modelRoots } from './model-roots.ts';
import { buildOutputRootPolicy } from './output-root.ts';
import { checkPaths } from './paths-policy.ts';
import { runtimeLayout } from './runtime-layout.ts';

import type { PathsConfig } from './config.ts';
import type { PathKey } from './paths-policy.ts';

let install: string;
beforeEach(() => {
  install = mkdtempSync(join(tmpdir(), 'default-folders-'));
});
afterEach(() => {
  rmSync(install, { recursive: true, force: true, maxRetries: 5 });
});

/** The engine home of the fake layout: beside the install folder, so the models folder can be judged alone. */
const engineHome = (): string => `${install}-engine`;

/** A layout like the packaged one (its models folder is `<install>\models`), the engine and data dirs elsewhere. */
const installedLayout = () => ({
  ...runtimeLayout(),
  modelsHome: () => join(install, 'models'),
  engineHome: () => `${engineHome()}\\`,
  enginesDir: () => `${engineHome()}\\`,
});

const setup = async (paths: PathsConfig = {}) => {
  const layout = installedLayout();
  const dataDir = `${install}-data`;
  const config = {
    ...(await loadConfig({ dataDir, modelsHome: layout.modelsHome() }, layout)),
    paths,
  };
  const check = (candidate: PathsConfig, key: PathKey) =>
    checkPaths({
      config,
      layout,
      candidate,
      keys: [key],
      engineHome: engineHomeOf(config, layout),
    });
  return { layout, config, check };
};

describe('the default folders', () => {
  it("make the install folder's models the first writable root, and paths.models replace it", async () => {
    const { config } = await setup();
    expect(catalogRoots(config).filter((root) => !root.readOnly)).toEqual([
      { path: join(install, 'models'), readOnly: false },
    ]);

    const chosen = { ...config, paths: { models: 'D:\\weights' } };
    expect(modelRoots(chosen)).not.toContain(join(install, 'models'));
    expect(catalogRoots(chosen).find((root) => !root.readOnly)?.path).toBe('D:\\weights');
  });

  it('read-only when the studio runs from the repo and the folder is on the system drive', async () => {
    const { config } = await setup();
    const onC = { ...config, modelsHome: 'C:\\Onart\\models' };

    expect(catalogRoots(onC).filter((root) => !root.readOnly)).toEqual([]);
  });

  it('lift the system-drive guard for an installed app, in the output roots and the settings folders', async () => {
    const { layout, config: repo } = await setup();
    const packagedLayout = { ...layout, mode: 'packaged' as const };
    const installed = await loadConfig({ dataDir: `${install}-data` }, packagedLayout);
    expect(repo.guardedDrive).toBeDefined();
    expect(installed.guardedDrive).toBeUndefined();

    const gallery = 'C:\\Users\\x\\Gallery';
    expect(buildOutputRootPolicy(repo, layout)(gallery)).toMatch(/drive/);
    expect(buildOutputRootPolicy(installed, packagedLayout)(gallery)).toBeUndefined();

    const judged = (studio: typeof repo) =>
      checkPaths({
        config: studio,
        layout: packagedLayout,
        candidate: { gallery },
        keys: ['gallery'],
        engineHome: engineHomeOf(studio, packagedLayout),
      });
    expect(judged(repo)).toMatchObject({ key: 'gallery', reason: 'system-drive' });
    expect(judged(installed)).toBeUndefined();
  });

  it('keep the output roots out of the models and engine folders', async () => {
    const { layout, config } = await setup();
    const policy = buildOutputRootPolicy(config, layout);

    expect(policy(join(install, 'models', 'out'))).toMatch(/a model folder/);
    expect(policy(join(engineHome(), 'out'))).toMatch(/engine's folder/);
    expect(policy(join(install, 'gallery'))).toBeUndefined();
  });

  it('refuse a gallery in the default models folder, and an engine folder that holds it', async () => {
    const { check } = await setup();

    expect(check({ gallery: join(install, 'models', 'g') }, 'gallery')).toMatchObject({
      reason: 'inside',
      what: 'models',
    });
    expect(check({ engine: install }, 'engine')).toMatchObject({ reason: 'holds', what: 'models' });
  });

  it('do not count the default models folder as an "other" folder that paths.models holds', async () => {
    const { check } = await setup();

    // the install folder holds the default models folder, which the choice replaces; in this fake
    // layout the engine and data dirs are elsewhere, so nothing else is held
    expect(check({ models: install }, 'models')).toBeUndefined();
    expect(check({ models: join(install, 'models') }, 'models')).toBeUndefined();
    expect(check({ models: join(install, 'elsewhere') }, 'models')).toBeUndefined();
    // …but not the engine home the studio runs from
    expect(check({ models: `${engineHome()}\\x` }, 'models')).toMatchObject({ reason: 'inside' });
  });
});
