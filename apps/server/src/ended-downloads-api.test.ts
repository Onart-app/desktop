/**
 * `models.endedDownloads`, `models.dismissFailed` and `models.deleteLeftover` on a studio started on port 0,
 * over the model world's temp roots and fake host: a cancelled download's `.part` is listed with its model's name and size,
 * resumes by queueing the file again, goes only on a call, and a failure is kept until it is tried again or dismissed.
 */
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import {
  DIFFUSION,
  MODEL,
  REMACRI,
  startStudio,
  stateOf,
  useModelWorld,
  VAE,
  world,
} from './testing/model-world.ts';
import { refusalOf } from './testing/refusal.ts';

import type { Blob } from './testing/model-world.ts';

useModelWorld();

type Studio = Awaited<ReturnType<typeof startStudio>>;

/** The diffusion file as `models.download` names it, and as the ended-downloads calls do (with its catalog). */
const diffusionFile = { target: MODEL, role: 'diffusion', variant: 'int8' } as const;
const diffusion = { catalog: 'models', ...diffusionFile } as const;
const vae = { catalog: 'models', target: MODEL, role: 'vae', variant: 'bf16' } as const;

/** Where a model file's `.part` lies in the writable root. */
const partOf = (one: Blob): string =>
  join(world.writableRoot, one.source.folder, `${one.name}.part`);

/** Writes a `.part` by hand (a stranger's, or a leftover of an older run). */
const writePart = (path: string, size: number): void => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, Buffer.alloc(size, 1));
};

/** Starts the diffusion file on a host that never finishes it, waits for its first bytes and stops it: its `.part` stays. */
const startAndStop = async ({ client, downloads }: Studio): Promise<void> => {
  world.slow = true;
  await client.models.download({ files: [diffusionFile] });
  await waitFor(
    () => downloads().some((one) => one.name === DIFFUSION.name && one.received > 0),
    'the first bytes of the diffusion file',
  );
  await client.models.cancelDownload();
};

describe('a cancelled download', () => {
  it('is listed with its model, name and size, resumes when queued again and leaves the list when it lands', async () => {
    const studio = await startStudio();
    const { client, downloads } = studio;
    await startAndStop(studio);

    const { leftovers, failed } = await client.models.endedDownloads();

    expect(failed).toEqual([]);
    expect(leftovers).toEqual([
      {
        ...diffusion,
        modelName: 'Qwen-Image 2.1',
        name: DIFFUSION.name,
        received: statSync(partOf(DIFFUSION)).size,
        total: DIFFUSION.source.bytes,
      },
    ]);
    expect(leftovers[0]?.received).toBeGreaterThan(0);

    world.slow = false;
    await client.models.download({ files: [diffusionFile] });
    expect((await client.models.endedDownloads()).leftovers).toEqual([]); // it is on the chain again
    await waitFor(() => stateOf(downloads(), DIFFUSION.name).includes('downloaded'), 'the file');

    expect(existsSync(partOf(DIFFUSION))).toBe(false);
    expect((await client.models.endedDownloads()).leftovers).toEqual([]);
  });

  it('is deleted on a call, and only the `.part` of the file the call names', async () => {
    const studio = await startStudio();
    const { client } = studio;
    await startAndStop(studio);
    writePart(partOf(REMACRI), 5000);
    writePart(join(world.writableRoot, 'diffusion_models', 'stranger.safetensors.part'), 7);
    const held = statSync(partOf(DIFFUSION)).size;

    expect((await client.models.endedDownloads()).leftovers.map((one) => one.name)).toEqual([
      DIFFUSION.name,
      REMACRI.name,
    ]);
    expect(await client.models.deleteLeftover(diffusion)).toEqual({ freedBytes: held });

    expect(existsSync(partOf(DIFFUSION))).toBe(false);
    expect(existsSync(partOf(REMACRI))).toBe(true);
    expect(
      existsSync(join(world.writableRoot, 'diffusion_models', 'stranger.safetensors.part')),
    ).toBe(true);
    expect((await client.models.endedDownloads()).leftovers.map((one) => one.name)).toEqual([
      REMACRI.name,
    ]);
  });

  it('is not deleted while its file downloads', async () => {
    const { client, downloads } = await startStudio();
    world.slow = true;
    await client.models.download({ files: [diffusionFile] });
    await waitFor(
      () => downloads().some((one) => one.name === DIFFUSION.name && one.received > 0),
      'the first bytes',
    );

    const running = await refusalOf(client.models.deleteLeftover(diffusion));

    expect(running.code).toBe('CONFLICT');
    expect(running.data).toMatchObject({ reason: 'downloading' });
    expect(existsSync(partOf(DIFFUSION))).toBe(true);
    await client.models.cancelDownload();
    expect(existsSync(partOf(DIFFUSION))).toBe(true);
  });
});

describe('a failed download', () => {
  it('is kept by the studio until it is queued again or dismissed', async () => {
    world.status = 404;
    const { client, downloads } = await startStudio();
    await client.models.download({ targets: [MODEL] });
    await waitFor(() => stateOf(downloads(), VAE.name).includes('failed'), 'both failures');

    const kept = (await client.models.endedDownloads()).failed;

    expect(kept.map((one) => one.name)).toEqual([DIFFUSION.name, VAE.name]);
    expect(kept[0]).toMatchObject({
      ...diffusion,
      modelName: 'Qwen-Image 2.1',
      total: DIFFUSION.source.bytes,
      error: { reason: 'http' },
    });

    world.status = undefined;
    await client.models.download({ files: [diffusionFile] });
    expect((await client.models.endedDownloads()).failed.map((one) => one.name)).toEqual([
      VAE.name,
    ]);
    await waitFor(() => stateOf(downloads(), DIFFUSION.name).includes('downloaded'), 'the retry');

    expect(await client.models.dismissFailed(vae)).toEqual({ dismissed: true });
    expect(await client.models.dismissFailed(vae)).toEqual({ dismissed: false });
    expect((await client.models.endedDownloads()).failed).toEqual([]);
  });
});
