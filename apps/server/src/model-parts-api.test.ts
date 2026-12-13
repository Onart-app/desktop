/**
 * What a press on a model page fetches: one file for a file's own download, the missing parts only for the whole model, and never a
 * part that already lies in the models folder under its catalog name and size or is on its way for another model.
 */
import { TEXT_ENCODER_ROLE } from '@onart/contracts';
import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import {
  DIFFUSION,
  DIFFUSION_INT4,
  ENCODER,
  fileOf,
  MODEL,
  put,
  qwenWithEncoder,
  startStudio,
  stateOf,
  useModelWorld,
  world,
} from './testing/model-world.ts';

useModelWorld();

/** A second model with a diffusion file of its own that shares the first one's VAE and text encoder. */
const sibling = () => {
  const base = qwenWithEncoder();
  return {
    ...base,
    id: 'qwen-sibling',
    label: 'Sibling',
    sources: {
      ...base.sources,
      diffusion: {
        folder: DIFFUSION_INT4.source.folder,
        default: 'only',
        variants: [
          {
            id: 'only',
            label: 'ONLY',
            url: DIFFUSION_INT4.source.url,
            bytes: DIFFUSION_INT4.source.bytes,
            sha256: DIFFUSION_INT4.source.sha256,
            origin: 'official' as const,
          },
        ],
      },
    },
  };
};

describe('models.download of a model page', () => {
  it('queues the one file a file row presses and none of the model’s other parts', async () => {
    world.slow = true;
    const { client } = await startStudio({ manifests: [qwenWithEncoder()] });

    const started = await client.models.download({
      files: [{ target: MODEL, role: 'diffusion' }],
    });

    expect(started.queued.map((one) => one.name)).toEqual([DIFFUSION.name]);
    const listing = await client.models.files({ models: [MODEL] });
    expect(fileOf(listing, MODEL, TEXT_ENCODER_ROLE)?.download).toBeUndefined();
    expect(fileOf(listing, MODEL, 'vae')?.download).toBeUndefined();
  });

  it('reads an encoder that lies under its catalog name and size as present, and queues no download for it', async () => {
    put(world.writableRoot, ENCODER);
    world.slow = true;
    const { client } = await startStudio({ manifests: [qwenWithEncoder()] });

    const listing = await client.models.files({ models: [MODEL] });
    const started = await client.models.download({ targets: [MODEL] });

    expect(fileOf(listing, MODEL, TEXT_ENCODER_ROLE)?.status.state).toBe('present');
    expect(started.queued.map((one) => one.role)).not.toContain(TEXT_ENCODER_ROLE);
  });

  it('fetches a part two models share once, so the second model’s press fails on no file that landed for the first', async () => {
    const { client, downloads } = await startStudio({ manifests: [qwenWithEncoder(), sibling()] });

    await client.models.download({ targets: [MODEL] });
    const second = await client.models.download({ targets: ['qwen-sibling'] });

    // the shared parts read as on their way for the second model too
    expect(second.queued.map((one) => one.role)).toEqual(['diffusion', 'vae', TEXT_ENCODER_ROLE]);
    await waitFor(
      () => stateOf(downloads(), DIFFUSION_INT4.name).includes('downloaded'),
      'the sibling’s own file',
    );
    expect(downloads().filter((event) => event.state === 'failed')).toEqual([]);
    expect(
      stateOf(downloads(), ENCODER.name).filter((state) => state === 'downloaded'),
    ).toHaveLength(1);
  });
});
