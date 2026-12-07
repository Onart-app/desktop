/**
 * The helper model a procedure runs, over the wire on a studio with the stub engine and a writable model root: a hand-placed upscaler the
 * user picks is the model of the press (the job's name, the child's sidecar, the child's own key), the default's child is a different one,
 * and an upscale by size makes a child named by its size. The rules are core's tests.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { cardIdOf, FrameSidecarSchema, SubmitResultSchema } from '@onart/contracts';
import { makeAdapterRegistry } from '@onart/core';
import { stubAdapter } from '@onart/stub';
import { describe, expect, it } from 'vitest';

import { noGpu } from './testing/no-gpu.ts';
import { ended, generate } from './testing/projects-world.ts';
import { fakeEngines, worldHolder } from './testing/studio-world.ts';

import type { Client } from './testing/studio-world.ts';
import type { Frame } from '@onart/contracts';

const holder = worldHolder({ prefix: 'pp-helper' });
holder.use();

const WEIGHTS = Buffer.from('a hand-placed upscaler');

/** A studio with a writable model root holding one hand-placed upscaler, no source reachable and no missing-file guard. */
const start = async () => {
  const kit = holder.get();
  const root = join(kit.base(), 'models');
  mkdirSync(join(root, 'upscale_models'), { recursive: true });
  writeFileSync(join(root, 'upscale_models', 'mine_x2.pth'), WEIGHTS);
  const { client } = await kit.start({
    dataDir: join(kit.base(), 'data'),
    modelsHome: root,
    options: {
      engines: fakeEngines,
      gpu: noGpu,
      adapters: makeAdapterRegistry([stubAdapter]),
      missingFiles: () => Promise.resolve([]),
      models: { roots: [{ path: root, readOnly: false }], manifests: [], postprocess: [] },
      helpers: { web: { fetch: () => Promise.reject(new Error('offline')) } },
    },
  });
  const project = await client.projects.add({
    slug: 'helpers',
    outputRoot: join(kit.base(), 'gallery', 'helpers'),
  });
  return { client, project };
};

/** Presses `request` on `source`, waits for its job and answers the job and the child. */
const press = async (
  client: Client,
  source: Frame,
  request: { kind: 'upscale-2048' | 'restore' } | { kind: 'upscale'; upscale: { scale: number } },
) => {
  const result = SubmitResultSchema.parse(
    await client.postprocess.run({ frameId: source.id, ...request }),
  );
  await ended(client, result.turnId, 1);
  const [job] = await client.jobs.list({ turnId: result.turnId });
  const [child] = (await client.frames.list({ turnId: result.turnId })).items;
  return { result, job, child };
};

const sidecarOf = (frame: Frame | undefined) =>
  FrameSidecarSchema.parse(JSON.parse(readFileSync(frame?.files.sidecar.win ?? '', 'utf8')));

describe('postprocess.run with a picked helper model', () => {
  it('runs the picked file, names it on the job and the child, and names none while nothing is picked', async () => {
    const { client, project } = await start();
    const [source] = await generate(client, project, [5]);
    if (source === undefined) {
      throw new Error('the stub made no frame');
    }

    // nothing is picked and the studio's own model is not on this PC: the press names no model, and none is taken for him
    const unpicked = await press(client, source, { kind: 'upscale-2048' });
    expect(unpicked.job?.helper).toBeUndefined();

    await client.settings.set({ helpers: { upscaler: 'mine_x2.pth' } });
    const picked = await press(client, source, { kind: 'upscale-2048' });

    expect(picked.result.cached).toEqual([]);
    expect(picked.child?.id).not.toBe(unpicked.child?.id);
    expect(picked.job?.helper).toBe('mine_x2');
    expect(sidecarOf(picked.child).helper).toEqual({
      name: 'mine_x2',
      sha256: createHash('sha256').update(WEIGHTS).digest('hex'),
    });
    expect(sidecarOf(unpicked.child).helper).toBeUndefined();

    await client.settings.set({ helpers: {} });
    const again = await press(client, source, { kind: 'upscale-2048' });
    expect(again.result.cached).toHaveLength(1);
  });

  it('queues one restore job and joins its result to the frame’s card at the frame’s size', async () => {
    const { client, project } = await start();
    const [source] = await generate(client, project, [5]);
    if (source === undefined) {
      throw new Error('the stub made no frame');
    }

    const { result, job, child } = await press(client, source, { kind: 'restore' });

    expect(result.jobIds).toHaveLength(1);
    expect(job).toMatchObject({ mode: 'restore' });
    expect(child).toMatchObject({
      mode: 'restore',
      width: source.width,
      height: source.height,
      parentId: source.id,
    });
    expect(cardIdOf(child ?? source)).toBe(cardIdOf(source));
  });

  it('makes a child of its own for a size, named by it', async () => {
    const { client, project } = await start();
    const [source] = await generate(client, project, [5]);
    if (source === undefined) {
      throw new Error('the stub made no frame');
    }

    const { child } = await press(client, source, { kind: 'upscale', upscale: { scale: 2 } });

    expect(child).toMatchObject({ mode: 'upscale', width: source.width * 2 });
    expect(child?.files.image.win).toMatch(/_x2\.png$/);
  });
});
