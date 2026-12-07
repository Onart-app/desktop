import { describe, expect, it } from 'vitest';

import { setup } from '../../testing/postprocess-world.ts';

describe('postprocess.run on the frame of a remote model', () => {
  it('runs on the local engine whatever made the frame, and never reaches the provider', async () => {
    const { submit, settle, source, engine, remoteEngine, jobs } = setup({
      remote: true,
    });
    const parent = await source('fake-remote');

    await submit({ frameId: parent.id, kind: 'upscale-2048' });
    await settle();

    expect(jobs.records.at(-1)?.job).toMatchObject({ state: 'done', model: 'fake-model' });
    expect(engine.calls.posts).toHaveLength(1);
    expect(remoteEngine.calls.posts).toEqual([]);
    expect(remoteEngine.calls.runs).toHaveLength(1); // the frame's own generation, nothing more
  });

  it('refuses engine-missing when the local engine is out of use, with a local model or none at all', async () => {
    for (const noModels of [false, true]) {
      const world = setup({ remote: true, noModels });
      const parent = await world.source('fake-remote');
      world.suspendEngine('The engine is not installed', 'engine-missing');

      await expect(
        world.submit({ frameId: parent.id, kind: 'upscale-2048' }),
      ).rejects.toMatchObject({
        code: 'ENGINE_UNAVAILABLE',
        details: { reason: 'engine-missing' },
      });
      expect(world.jobs.records).toHaveLength(1);
      expect(world.remoteEngine.calls.posts).toEqual([]);
    }
  });
});
