/**
 * The model an imported picture's procedure runs on (it has no model of its own): the first real model's engine while one is
 * registered, the stub only when nothing else is. The studio holds the stub and a fake `comfy` engine, which records the jobs it runs.
 */
import { join } from 'node:path';

import { SubmitResultSchema } from '@onart/contracts';
import { makeAdapterRegistry } from '@onart/core';
import { makeSampleImage } from '@onart/infra/testing';
import { stubAdapter } from '@onart/stub';
import { describe, expect, it } from 'vitest';

import { buildAdapterRegistry } from './adapters.ts';
import { noGpu } from './testing/no-gpu.ts';
import { ended } from './testing/projects-world.ts';
import { engineSetup, worldHolder } from './testing/studio-world.ts';

import type { FakeComfyEngine } from './testing/fake-comfy-engine.ts';
import type { AdapterRegistry } from '@onart/core';

const holder = worldHolder({ prefix: 'pp-imported' });
holder.use();

/** Imports a picture, upscales it and answers the job and the engine's recorded post-processing jobs. */
const upscaleImported = async (adapters: AdapterRegistry) => {
  const kit = holder.get();
  let comfy: FakeComfyEngine | undefined;
  const { client } = await kit.start({
    dataDir: join(kit.base(), 'data'),
    options: {
      engines: engineSetup({
        onFake: (engine) => {
          comfy = engine;
        },
      }),
      gpu: noGpu,
      adapters,
      missingFiles: () => Promise.resolve([]),
    },
  });
  const [project] = await client.projects.list();
  const imported = await client.frames.import({
    projectId: project?.id ?? 'prj_0000000000',
    files: [
      new File([new Uint8Array(await makeSampleImage({ format: 'png', seed: 3 }))], 'photo.png', {
        type: 'image/png',
      }),
    ],
  });
  const source = imported.items.find((item) => item.kind === 'added')?.frame;
  if (source === undefined || comfy === undefined) {
    throw new Error('the import added nothing, or the studio has no fake engine');
  }
  const result = SubmitResultSchema.parse(
    await client.postprocess.run({ kind: 'upscale-2048', frameId: source.id }),
  );
  await ended(client, result.turnId, 1);
  const [job] = await client.jobs.list({ turnId: result.turnId });
  return { job, posts: comfy.posts };
};

describe('the procedure of an imported picture', () => {
  it("runs on a real model's engine while one is registered, never the stub", async () => {
    const { job, posts } = await upscaleImported(buildAdapterRegistry({ mode: 'dev' }));

    expect(job).toMatchObject({ state: 'done' });
    expect(job?.model).not.toBe('stub');
    expect(posts).toHaveLength(1);
  });

  it('runs on the stub when the stub is the only model', async () => {
    const { job, posts } = await upscaleImported(makeAdapterRegistry([stubAdapter]));

    expect(job).toMatchObject({ state: 'done', model: 'stub' });
    expect(posts).toEqual([]);
  });
});
