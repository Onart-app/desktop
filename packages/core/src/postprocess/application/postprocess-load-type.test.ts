import { describe, expect, it } from 'vitest';

import { setup } from '../../testing/postprocess-world.ts';

import type { EnginePart } from '../../memory/index.ts';

/** SeedVR2's model: a diffusion loader whose job is a procedure, so it carries the helper switch's type. */
const SEEDVR2: EnginePart = {
  key: 'diffusion:0000000000000002',
  role: 'diffusion',
  class: 'UNETLoader',
  loadType: 'aux',
};

describe('postprocess.run and a procedure part with a diffusion loader', () => {
  it('names the helper switch, never the diffusion one, when it is refused with the diffusion switch on', async () => {
    const world = setup({ memory: { parts: [SEEDVR2], auto: { diffusion: true } } });
    const parent = await world.source();

    await expect(
      world.submit({ frameId: parent.id, kind: 'upscale-2048', ifNotLoaded: 'refuse' }),
    ).rejects.toMatchObject({
      code: 'MODEL_NOT_LOADED',
      details: { hint: 'onart load --pp upscale-2048, or turn on memory.autoLoad.aux' },
    });
  });

  it('is accepted with the helper switch on, whatever the diffusion switch says', async () => {
    const world = setup({ memory: { parts: [SEEDVR2], auto: { aux: true } } });
    const parent = await world.source();

    const result = await world.submit({
      frameId: parent.id,
      kind: 'upscale-2048',
      ifNotLoaded: 'refuse',
    });

    expect(result.jobIds).toHaveLength(1);
  });
});
