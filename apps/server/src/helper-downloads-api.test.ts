/**
 * A helper model's download on the studio's one chain: it is listed in `models.downloads` while it runs, a failure is kept and dismissed
 * as a LoRA's is, and its `.part` is deleted only where a download of the studio's writes (a catalog row's or an origin's place). Temp roots only;
 * the user's model folders are never touched.
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { makeAdapterRegistry } from '@onart/core';
import { stubAdapter } from '@onart/stub';
import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { startFakeHf } from './testing/fake-hf.ts';
import { noGpu } from './testing/no-gpu.ts';
import { refusalOf } from './testing/refusal.ts';
import { safetensorsBytes } from './testing/safetensors.ts';
import { downloaderOver, fakeEngines, worldHolder } from './testing/studio-world.ts';

const holder = worldHolder({ prefix: 'helper-downloads' });
holder.use();

const REPO = 'Comfy-Org/BiRefNet';
const ID = 'cutout:birefnet.safetensors';
const FILE = { catalog: 'helpers', id: ID } as const;
const WEIGHTS = safetensorsBytes({
  'bb.layers.1.blocks.0.attn.relative_position_index': {
    dtype: 'I64',
    shape: [1],
    data_offsets: [0, 0],
  },
  'bb.patch_embed.proj.weight': { dtype: 'F32', shape: [192, 3, 4, 4], data_offsets: [0, 0] },
});

/** A studio over a fake Hugging Face; `broken` makes the file's own address answer 500 (the repo calls stay fine). */
const start = async (broken = false) => {
  const kit = holder.get();
  const hf = kit.keep(
    await startFakeHf({
      repos: [{ id: REPO, license: 'mit', files: { 'birefnet.safetensors': WEIGHTS } }],
      lists: {},
    }),
  );
  const root = join(kit.base(), 'models');
  mkdirSync(root, { recursive: true });
  const roots = [{ path: root, readOnly: false }];
  const fetchOf: typeof fetch = (input, init) =>
    broken && (input instanceof Request ? input.url : input.toString()).includes('/resolve/')
      ? Promise.resolve(new Response('no', { status: 500 }))
      : hf.fetch(input, init);
  const { client } = await kit.start({
    dataDir: join(kit.base(), 'data'),
    modelsHome: root,
    options: {
      engines: fakeEngines,
      gpu: noGpu,
      adapters: makeAdapterRegistry([stubAdapter]),
      missingFiles: () => Promise.resolve([]),
      models: { roots, manifests: [], postprocess: [], downloader: downloaderOver(fetchOf) },
      hub: { fetch: hf.fetch, roots, filler: { throttleMs: 0 } },
      helpers: { web: { fetch: () => Promise.reject(new Error('offline')) } },
    },
  });
  // the catalog answers from its cached lists and refreshes behind: a fresh studio's first answer holds only the seed, and the
  // `.part` of a file is the studio's by its row or its origin, so the acts wait until the refresh has brought the row
  await waitFor(
    async () => (await client.helpers.list({})).items.some((row) => row.id === ID),
    'the lists the catalog answers from',
  );
  return { client, hf, root };
};

describe('a helper model on the download chain', () => {
  it('is listed while it runs, its `.part` cannot be deleted under it, and its stop leaves a `.part` the studio lists and deletes', async () => {
    const { client, hf, root } = await start();
    hf.hold.add(`${REPO}/birefnet.safetensors`);
    const part = join(root, 'background_removal', 'birefnet.safetensors.part');

    await client.helpers.download({ id: ID });
    await waitFor(
      async () => (await client.models.downloads()).downloads.length > 0,
      'the helper file on the chain',
    );
    expect((await client.models.downloads()).downloads).toMatchObject([
      { catalog: 'helpers', id: ID, name: 'birefnet.safetensors' },
    ]);
    await waitFor(() => existsSync(part), 'the first bytes');
    // the running file's `.part` is refused, in the id's own case or another one
    expect((await client.models.endedDownloads()).leftovers).toMatchObject([]);
    expect((await refusalOf(client.models.deleteLeftover(FILE))).code).toBe('CONFLICT');
    const upper = { ...FILE, id: 'cutout:BiRefNet.safetensors' } as const;
    expect((await refusalOf(client.models.deleteLeftover(upper))).code).toBe('CONFLICT');
    await client.helpers.cancel({ id: ID });
    await waitFor(async () => (await client.models.downloads()).downloads.length === 0, 'the stop');

    hf.hold.clear();
    rmSync(part, { force: true }); // the held body is cut short with filler: no prefix to resume
    await client.helpers.download({ id: ID });
    await waitFor(
      async () => (await client.helpers.detail({ id: ID })).state.state === 'present',
      'the file',
    );
    expect(existsSync(part)).toBe(false);

    // a `.part` at that place again (the landed file left an origin too) is listed and deleted
    writeFileSync(part, Buffer.alloc(7, 1));
    expect((await client.models.endedDownloads()).leftovers).toMatchObject([
      { ...FILE, name: 'birefnet.safetensors', received: 7 },
    ]);
    expect(await client.models.deleteLeftover(FILE)).toEqual({ freedBytes: 7 });
    expect(existsSync(part)).toBe(false);
  });

  it('keeps a failed download until it is dismissed, as a LoRA does, and its `.part` is the studio’s before any origin', async () => {
    const { client, root } = await start(true);

    await client.helpers.download({ id: ID });
    await waitFor(
      async () => (await client.models.endedDownloads()).failed.length > 0,
      'the failure',
    );

    const { failed } = await client.models.endedDownloads();
    expect(failed).toMatchObject([{ ...FILE, name: 'birefnet.safetensors' }]);
    expect(failed[0]?.error.reason).toBeTruthy();
    expect(await client.models.dismissFailed(FILE)).toEqual({ dismissed: true });
    expect((await client.models.endedDownloads()).failed).toEqual([]);

    // what a first failure leaves: no origin yet, but the place is the one the catalog's row downloads to
    const part = join(root, 'background_removal', 'birefnet.safetensors.part');
    writeFileSync(part, Buffer.alloc(5, 1));
    expect((await client.models.endedDownloads()).leftovers).toMatchObject([
      { ...FILE, name: 'birefnet.safetensors', received: 5 },
    ]);
    expect(await client.models.deleteLeftover(FILE)).toEqual({ freedBytes: 5 });
    expect(existsSync(part)).toBe(false);
  });
});
