/**
 * `checkPaths`: every folder the «Теки» settings refuse, as a typed reason. A pure judge over a
 * config and a layout: the folders are made up inside a temp folder, no studio starts. `settings-paths-api.test.ts`
 * proves that `settings.set` hands a refusal to the client and writes nothing.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadConfig } from './config.ts';
import { checkPaths } from './paths-policy.ts';
import { runtimeLayout } from './runtime-layout.ts';
import { testDriveRoot } from './testing/test-drive.ts';

import type { PathsConfig } from './config.ts';
import type { PathKey } from './paths-policy.ts';

let base: string;
let dataDir: string;
beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), 'paths-policy-'));
  dataDir = join(base, 'data');
  mkdirSync(dataDir);
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(base, { recursive: true, force: true, maxRetries: 5 });
});

/** A refusal as the client reads it: the key, the typed reason and what the folder lies in or holds. */
interface Expected {
  readonly key: PathKey;
  readonly reason: string;
  readonly what?: string;
}

/** One case: the paths already set, the folder typed for `key`, and the typed refusal (undefined: accepted). */
type Row = readonly [set: PathsConfig, typed: PathsConfig, expected: Expected | undefined];

/** Judges every row over a studio; the keys named are the ones of `typed`. */
const judgeRows = async (rows: readonly Row[]): Promise<void> => {
  const layout = runtimeLayout();
  const config = await loadConfig({ dataDir }, layout);
  for (const [set, typed, expected] of rows) {
    const candidate = { ...set, ...typed };
    const refusal = checkPaths({
      config: { ...config, paths: set },
      layout,
      candidate,
      engineHome: layout.engineHome(dataDir),
      keys: Object.keys(typed) as PathKey[],
    });
    const { key, reason, what } = refusal ?? {};
    expect(
      refusal === undefined ? undefined : { key, reason, ...(what ? { what } : {}) },
      JSON.stringify(typed),
    ).toEqual(expected);
  }
};

const home = (): string => runtimeLayout().engineHome(dataDir);

describe('checkPaths', () => {
  it('says system-drive, no-drive, not-local and drive-root', async () => {
    const letter = Array.from('ZYXWVUTSRQPONMLKJIHGFED').find((one) => !existsSync(`${one}:\\`));
    await judgeRows([
      [{}, { models: 'C:\\Models' }, { key: 'models', reason: 'system-drive' }],
      [{}, { gallery: 'C:\\Users\\x\\Gallery' }, { key: 'gallery', reason: 'system-drive' }],
      [{}, { engine: 'C:\\Engine' }, { key: 'engine', reason: 'system-drive' }],
      [{}, { models: `${letter ?? 'Z'}:\\Models` }, { key: 'models', reason: 'no-drive' }],
      [
        {},
        { gallery: '\\\\wsl.localhost\\Ubuntu\\home\\x' },
        { key: 'gallery', reason: 'not-local' },
      ],
      [{}, { engine: testDriveRoot() }, { key: 'engine', reason: 'drive-root' }],
    ]);
  });

  it('types Comfy Desktop’s model folder apart from the studio’s own model folders', async () => {
    const userHome = join(base, 'user');
    vi.stubEnv('USERPROFILE', userHome);
    const desktop = join(userHome, 'Documents', 'ComfyUI', 'models');
    const extra = join(base, 'extra');
    const inside = (key: PathKey, what: string): Expected => ({ key, reason: 'inside', what });
    await judgeRows([
      [{}, { models: desktop }, inside('models', 'desktop-models')],
      [{}, { models: join(desktop, 'checkpoints') }, inside('models', 'desktop-models')],
      [{}, { gallery: join(desktop, 'out') }, inside('gallery', 'desktop-models')],
      [{}, { engine: join(desktop, 'engine') }, inside('engine', 'desktop-models')],
      [{ models: extra }, { gallery: join(extra, 'out') }, inside('gallery', 'models')],
      [{ models: extra }, { engine: join(extra, 'engine') }, inside('engine', 'models')],
    ]);
  });

  it('keeps the engine’s folders, the service folders, the gallery and the models folder apart', async () => {
    const [gallery, models, configured] = ['gallery', 'models', 'engine-home'].map((name) =>
      join(base, name),
    );
    const inside = (key: PathKey, what: string): Expected => ({ key, reason: 'inside', what });
    await judgeRows([
      // the engine's folders: the home in use, its `engines\` folder, and the home just configured
      [{}, { models: join(home(), 'models') }, inside('models', 'engine')],
      [{}, { gallery: join(home(), 'out') }, inside('gallery', 'engine')],
      [{}, { gallery: join(dirname(home()), 'out') }, inside('gallery', 'engine')],
      [
        { engine: configured },
        { models: join(configured ?? '', 'models') },
        inside('models', 'engine'),
      ],
      [
        { engine: configured },
        { gallery: join(configured ?? '', 'out') },
        inside('gallery', 'engine'),
      ],
      // the data dir's service folders
      [{}, { gallery: join(dataDir, 'logs', 'x') }, inside('gallery', 'service')],
      [{}, { models: join(dataDir, 'cache') }, inside('models', 'service')],
      [{}, { engine: join(dataDir, 'run') }, inside('engine', 'service')],
      // the gallery and the models folder out of each other
      [{ gallery, models }, { models: join(gallery ?? '', 'm') }, inside('models', 'gallery')],
      [{ gallery, models }, { gallery: join(models ?? '', 'g') }, inside('gallery', 'models')],
      [{ gallery, models }, { engine: join(gallery ?? '', 'e') }, inside('engine', 'gallery')],
      [{ gallery, models }, { engine: join(models ?? '', 'e') }, inside('engine', 'models')],
    ]);
  });

  it('refuses an engine or models folder that would hold a folder the studio keeps', async () => {
    const parent = join(base, 'art');
    const holds = (key: PathKey, what: string): Expected => ({ key, reason: 'holds', what });
    const inside = (key: PathKey, what: string): Expected => ({ key, reason: 'inside', what });
    const models = join(base, 'x', 'extra');
    await judgeRows([
      [{}, { engine: dataDir }, holds('engine', 'data')],
      [{}, { models: dataDir }, holds('models', 'data')],
      [{}, { models: base }, holds('models', 'data')],
      [{ models }, { engine: join(base, 'x') }, holds('engine', 'models')],
      [{ gallery: join(parent, 'Gallery') }, { models: parent }, holds('models', 'gallery')],
      [{ gallery: join(parent, 'Gallery') }, { engine: parent }, holds('engine', 'gallery')],
      [{}, { models: dirname(home()) }, inside('models', 'engine')],
      // the home in use: nothing inside it, its parent would hold it, the home itself is fine
      [{}, { engine: join(home(), 'ComfyUI', 'x') }, inside('engine', 'engine')],
      [{}, { engine: dirname(home()) }, holds('engine', 'engine')],
      [{}, { engine: home() }, undefined],
    ]);
  });

  it('takes a build in the Onart folder’s engines beside its models, and still refuses one in the Onart folder itself', async () => {
    const layout = runtimeLayout();
    const config = await loadConfig({ dataDir }, layout);
    const root = join(base, 'onart');
    const [engines, models] = [join(root, 'engines'), join(root, 'models')];
    mkdirSync(join(models, 'diffusion_models'), { recursive: true });
    const judge = (engine: string) =>
      checkPaths({
        config: { ...config, paths: { engine: engines, models } },
        layout,
        candidate: { models, engine },
        engineHome: engines,
        keys: ['engine'],
      });

    expect(judge(join(engines, 'comfy-v0.44.2-6203a06e'))).toBeUndefined();
    expect(judge(join(root, 'comfy-v0.44.2-6203a06e'))).toMatchObject({
      reason: 'holds',
      what: 'models',
      at: models,
    });
    expect(judge(join(models, 'comfy-v0.44.2-6203a06e'))).toMatchObject({
      reason: 'inside',
      what: 'models',
    });
    expect(judge(join(engines, 'comfy-v0.44.2-6203a06e', 'ComfyUI'))).toMatchObject({
      reason: 'inside',
      what: 'engine',
    });
  });

  it('judges only the keys that are named, and accepts a good place', async () => {
    const layout = runtimeLayout();
    const config = await loadConfig({ dataDir }, layout);
    // a hand-edited file holds a folder the policy would refuse today: another key's change does not judge it
    const refusal = checkPaths({
      config,
      layout,
      candidate: { models: 'C:\\Old', gallery: join(base, 'gallery') },
      engineHome: home(),
      keys: ['gallery'],
    });
    expect(refusal).toBeUndefined();
  });
});
