/**
 * A helper model a call names for one press (`helper`) runs though the settings pick another: its job finds the parts of the helper
 * fixed on it, on an engine that names its parts and starts them absent (the memory rig), and the pick stays as it was.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { SubmitResultSchema } from '@onart/contracts';
import { makeAdapterRegistry } from '@onart/core';
import { stubAdapter } from '@onart/stub';
import { describe, expect, it } from 'vitest';

import { memoryRig } from './testing/memory-rig.ts';
import { ended, generate } from './testing/projects-world.ts';
import { worldHolder } from './testing/studio-world.ts';

const holder = worldHolder({ prefix: 'pp-oneoff' });
holder.use();

describe('postprocess.run with a helper named for one call', () => {
  it('runs the named helper beside a different pick, and leaves the pick as it was', async () => {
    const kit = holder.get();
    const root = join(kit.base(), 'models');
    mkdirSync(join(root, 'upscale_models'), { recursive: true });
    for (const file of ['picked_x2.pth', 'named_x2.pth']) {
      writeFileSync(join(root, 'upscale_models', file), Buffer.from(file));
    }
    const { engines, gpu } = memoryRig();
    const { client } = await kit.start({
      dataDir: join(kit.base(), 'data'),
      modelsHome: root,
      options: {
        engines,
        gpu,
        adapters: makeAdapterRegistry([stubAdapter]),
        missingFiles: () => Promise.resolve([]),
        models: { roots: [{ path: root, readOnly: false }], manifests: [], postprocess: [] },
        helpers: { web: { fetch: () => Promise.reject(new Error('offline')) } },
      },
    });
    const project = await client.projects.add({
      slug: 'oneoff',
      outputRoot: join(kit.base(), 'gallery', 'oneoff'),
    });
    // the jobs bring their own parts in: the engine starts every part absent
    await client.settings.set({
      memory: { autoLoad: { diffusion: true, aux: true, llm: false } },
      helpers: { upscaler: 'picked_x2.pth' },
    });
    const [source] = await generate(client, project, [5]);
    if (source === undefined) {
      throw new Error('the stub made no frame');
    }

    const result = SubmitResultSchema.parse(
      await client.postprocess.run({
        frameId: source.id,
        kind: 'upscale-2048',
        helper: 'upscaler:named_x2.pth',
      }),
    );
    await ended(client, result.turnId, 1);

    const [job] = await client.jobs.list({ turnId: result.turnId });
    expect(job).toMatchObject({ state: 'done', helper: 'named_x2' });
    expect((await client.frames.list({ turnId: result.turnId })).items).toHaveLength(1);
    expect((await client.settings.get()).helpers?.upscaler).toBe('picked_x2.pth');
  });
});
