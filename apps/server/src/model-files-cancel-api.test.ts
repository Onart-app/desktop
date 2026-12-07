/** `models.cancelDownload` and a file the card cannot run, on a studio started on port 0 over the model world (`testing/model-world.ts`). */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { HARDWARE_CLASSES, fakeHardwareProbe } from '@onart/core/testing';
import { describe, expect, it } from 'vitest';

import {
  DIFFUSION,
  DIFFUSION_INT4,
  fileOf,
  MODEL,
  qwen,
  REMACRI,
  startStudio,
  stateOf,
  useModelWorld,
  VAE,
  world,
} from './testing/model-world.ts';
import { waitFor } from '@onart/contracts/testing';

useModelWorld();

describe('a file the card cannot run', () => {
  it('is marked once the card is read, and the pick and the crown leave it', async () => {
    const manifest = qwen();
    const diffusion = manifest.sources?.diffusion;
    if (diffusion === undefined) {
      throw new Error('no diffusion role');
    }
    const { client } = await startStudio(
      {
        manifests: [
          {
            ...manifest,
            sources: {
              ...manifest.sources,
              diffusion: {
                ...diffusion,
                default: 'int4',
                variants: diffusion.variants.map((one) =>
                  one.id === 'int4'
                    ? { ...one, origin: 'official' as const, minComputeCap: 10 }
                    : one,
                ),
              },
            },
          },
        ],
      },
      undefined,
      { probe: fakeHardwareProbe(HARDWARE_CLASSES.nvidia24) },
    );
    const read = () => client.models.files({ models: [MODEL] });
    await waitFor(
      async () => fileOf(await read(), MODEL, 'diffusion', 'int4')?.variant?.unsupported === true,
      'the card read',
    );

    const files = await read();

    expect(fileOf(files, MODEL, 'diffusion')?.variant?.id).toBe('int8');
    expect(fileOf(files, MODEL, 'diffusion', 'int8')?.variant?.recommended).toBe(true);
    expect(fileOf(files, MODEL, 'diffusion', 'int4')?.variant?.recommended).toBe(false);
    expect(fileOf(files, MODEL, 'diffusion', 'int8')?.variant?.unsupported).toBeUndefined();
  });
});

describe('models.cancelDownload', () => {
  it('stops the running file and the queued ones, keeps the .part and clears the progress', async () => {
    world.slow = true;
    const { client, downloads } = await startStudio();
    await client.models.download({ targets: [MODEL, 'upscale-2048'] });
    await waitFor(() => stateOf(downloads(), DIFFUSION.name).includes('downloading'), 'progress');

    const running = await client.models.files();
    expect(fileOf(running, MODEL, 'diffusion')?.download?.state).toBe('downloading');
    expect(fileOf(running, MODEL, 'vae')?.download).toMatchObject({ state: 'queued', percent: 0 });

    const result = await client.models.cancelDownload();

    expect(result.cancelled.map((one) => one.name)).toEqual([
      DIFFUSION.name,
      VAE.name,
      REMACRI.name,
    ]);
    expect(downloads().filter((event) => event.state === 'cancelled')).toHaveLength(3);
    expect(existsSync(join(world.writableRoot, 'diffusion_models', `${DIFFUSION.name}.part`))).toBe(
      true,
    );
    expect(existsSync(join(world.writableRoot, 'diffusion_models', DIFFUSION.name))).toBe(false);
    const files = await client.models.files();
    expect(
      files.flatMap((target) => target.files).every((file) => file.download === undefined),
    ).toBe(true);
    expect(await client.models.cancelDownload()).toEqual({ cancelled: [] });
  });

  it('with a target stops that model only: a queued one leaves the running one alone, the running one lets the next take its turn', async () => {
    world.slow = true;
    const { client, downloads } = await startStudio();
    expect(await client.models.cancelDownload({ target: MODEL })).toEqual({ cancelled: [] });
    await client.models.download({ targets: [MODEL, 'upscale-2048'] });
    await waitFor(() => stateOf(downloads(), DIFFUSION.name).includes('downloading'), 'progress');

    const queued = await client.models.cancelDownload({ target: 'upscale-2048' });

    expect(queued.cancelled.map((one) => one.name)).toEqual([REMACRI.name]);
    expect(stateOf(downloads(), DIFFUSION.name)).not.toContain('cancelled');
    const files = await client.models.files();
    expect(fileOf(files, MODEL, 'diffusion')?.download?.state).toBe('downloading');
    expect(fileOf(files, MODEL, 'vae')?.download?.state).toBe('queued');

    const running = await client.models.cancelDownload({ target: MODEL });

    expect(running.cancelled.map((one) => one.name)).toEqual([DIFFUSION.name, VAE.name]);
    expect(await client.models.cancelDownload({ target: 'upscale-2048' })).toEqual({
      cancelled: [],
    });
  });

  it('with a file stops that file alone: the running one of a model leaves its queued sibling in the queue', async () => {
    world.slow = true;
    const { client, downloads } = await startStudio();
    await client.models.download({ targets: [MODEL] });
    await waitFor(() => stateOf(downloads(), DIFFUSION.name).includes('downloading'), 'progress');

    const stopped = await client.models.cancelDownload({
      file: { target: MODEL, role: 'diffusion' },
    });

    expect(stopped.cancelled.map((one) => one.name)).toEqual([DIFFUSION.name]);
    const files = await client.models.files();
    expect(fileOf(files, MODEL, 'diffusion')?.download).toBeUndefined();
    expect(fileOf(files, MODEL, 'vae')?.download).toBeDefined();
    await client.models.cancelDownload();
  });

  it('a stop of a whole model starts none of the files still waiting: each is a batch of its own, the chain must not reach them', async () => {
    world.slow = true;
    const { client, downloads } = await startStudio();
    await client.models.download({ targets: [MODEL] });
    await waitFor(() => stateOf(downloads(), DIFFUSION.name).includes('downloading'), 'progress');

    await client.models.cancelDownload({ target: MODEL });

    expect(existsSync(join(world.writableRoot, 'vae', `${VAE.name}.part`))).toBe(false);
    expect(stateOf(downloads(), VAE.name)).toEqual(['queued', 'cancelled']);
  });

  it('with a file and no variant stops the file a download with the same ref queued, a role off the fit pick included', async () => {
    world.slow = true;
    const manifest = qwen();
    const vae = manifest.sources?.vae;
    const { client, downloads } = await startStudio({
      manifests: [
        {
          ...manifest,
          sources: {
            ...manifest.sources,
            ...(vae && {
              vae: {
                ...vae,
                variants: [
                  ...vae.variants,
                  {
                    ...DIFFUSION_INT4.source,
                    url: DIFFUSION_INT4.source.url,
                    id: 'int4',
                    label: 'INT4',
                    origin: 'official' as const,
                  },
                ],
              },
            }),
          },
        },
      ],
    });
    await client.models.download({ targets: [MODEL] });
    await waitFor(() => stateOf(downloads(), DIFFUSION.name).includes('downloading'), 'progress');

    const stopped = await client.models.cancelDownload({ file: { target: MODEL, role: 'vae' } });

    expect(stopped.cancelled.map((one) => one.name)).toEqual([VAE.name]);
    await client.models.cancelDownload();
  });
});
