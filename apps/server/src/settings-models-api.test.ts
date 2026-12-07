/**
 * `paths.models` is the model-download root and it is live: with no writable
 * model folder a download is refused; once `settings.set` names one, the next download goes there
 * with no restart; forgetting it takes the root away again. The sources are a fake HTTP host
 * (`testing/model-world.ts`); Comfy Desktop's folders are no model root: nothing in them is read.
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  DIFFUSION,
  fileOf,
  MODEL,
  put,
  REMACRI,
  startConfiguredStudio,
  useModelWorld,
  VAE,
  world,
} from './testing/model-world.ts';
import { refusalOf } from './testing/refusal.ts';
import { waitFor } from '@onart/contracts/testing';

useModelWorld();

afterEach(() => {
  vi.unstubAllEnvs();
});

/** An install on the system drive: its own models folder is read-only, so no root is writable. */
const INSTALLED_ON_C = 'C:\\Onart\\models';

describe("the app's own models folder is the default download root", () => {
  it('takes the downloads with no setting, creates itself, and is the folder pathsInForce names', async () => {
    const { client } = await startConfiguredStudio();
    expect(existsSync(world.modelsHome)).toBe(false);
    expect((await client.settings.get()).pathsInForce.models).toBe(world.modelsHome);

    await client.models.download({ targets: [MODEL] });
    await waitFor(
      () =>
        existsSync(join(world.modelsHome, 'diffusion_models', DIFFUSION.name)) &&
        existsSync(join(world.modelsHome, 'vae', VAE.name)),
      'the downloads',
    );

    const files = await client.models.files();
    expect(fileOf(files, MODEL, 'diffusion')?.status).toMatchObject({
      state: 'present',
      root: world.modelsHome,
      readOnly: false,
    });
  });

  it('lists nothing from Comfy Desktop’s folders, though a catalog file lies in one', async () => {
    const home = dirname(world.modelsHome);
    vi.stubEnv('USERPROFILE', home);
    vi.stubEnv('HOME', home);
    put(join(home, 'Documents', 'ComfyUI', 'models'), DIFFUSION);
    const { client } = await startConfiguredStudio();

    const diffusion = fileOf(await client.models.files({ models: [MODEL] }), MODEL, 'diffusion');

    expect(diffusion?.status.state).toBe('missing');
  });

  it('gives way to paths.models, live, and takes the root back when the key is forgotten', async () => {
    const { client } = await startConfiguredStudio();
    await client.settings.set({ paths: { models: world.writableRoot } });
    expect((await client.settings.get()).pathsInForce.models).toBe(world.writableRoot);

    await client.models.download({ targets: ['upscale-2048'] });
    await waitFor(
      () => existsSync(join(world.writableRoot, 'upscale_models', REMACRI.name)),
      'the download',
    );
    expect(existsSync(world.modelsHome)).toBe(false);

    await client.settings.set({ paths: { models: '' } });
    expect((await client.settings.get()).pathsInForce.models).toBe(world.modelsHome);
  });
});

describe('paths.models as the download root', () => {
  it('is refused without a writable root, downloads into the folder set at run time, and the root goes when the key is forgotten', async () => {
    const { client } = await startConfiguredStudio(INSTALLED_ON_C);

    const none = await refusalOf(client.models.download({ targets: [MODEL] }));
    expect(none.code).toBe('CONFLICT');
    expect(none.data).toMatchObject({ reason: 'no-model-root' });

    await client.settings.set({ paths: { models: world.writableRoot } });

    const queued = await client.models.download({ targets: [MODEL] });
    expect(queued.queued.map((one) => one.role).sort()).toEqual(['diffusion', 'vae']);
    const diffusion = join(world.writableRoot, 'diffusion_models', DIFFUSION.name);
    const vae = join(world.writableRoot, 'vae', VAE.name);
    await waitFor(() => existsSync(diffusion) && existsSync(vae), 'the downloads');
    expect(fileOf(await client.models.files(), MODEL, 'diffusion')?.status).toMatchObject({
      state: 'present',
      root: world.writableRoot,
      readOnly: false,
    });

    await client.settings.set({ paths: { models: '' } });

    // the files still lie in the folder, but it is no longer one of the model roots
    const files = await client.models.files({ models: [MODEL] });
    expect(fileOf(files, MODEL, 'diffusion')?.status).toMatchObject({ state: 'missing' });
    const refused = await refusalOf(client.models.download({ targets: [MODEL] }));
    expect(refused.data).toMatchObject({ reason: 'no-model-root' });
  });
});
