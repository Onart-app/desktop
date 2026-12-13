/**
 * The record of downloaded model files on a studio started on port 0: a finished download writes its row (the file's sha256 and path
 * under the models folder) and a file that was there before writes none. The sources are the model world's fake host.
 */
import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import {
  DIFFUSION,
  MODEL,
  originsOf,
  put,
  startStudio,
  stateOf,
  useModelWorld,
  VAE,
  world,
} from './testing/model-world.ts';

useModelWorld();

describe('the record of downloaded model files', () => {
  it('holds each finished download by its sha256 and its path under the models folder, and not a file that was there before', async () => {
    put(world.writableRoot, VAE);
    const { client, downloads } = await startStudio();
    expect(originsOf()).toEqual([]);

    await client.models.download({ targets: [MODEL] });
    await waitFor(
      () => stateOf(downloads(), DIFFUSION.name).includes('downloaded'),
      'the diffusion file',
    );

    expect(originsOf()).toEqual([
      {
        sha256: DIFFUSION.source.sha256,
        path: `diffusion_models/${DIFFUSION.name}`,
        bytes: DIFFUSION.source.bytes,
      },
    ]);
  });
});
