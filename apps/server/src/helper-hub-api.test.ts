/**
 * `helpers.*` on a studio over a fake Hugging Face and no network: the lists a source gives, a download checked by its hash into
 * the model folder, the pick answered by `models.files`, and a delete that moves only a file the studio proved its own. Temp roots
 * only; the user's model folders are never touched.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  CLIENT_HEADER,
  CONFIRMED_HEADER,
  CONFIRMED_VALUE,
  HelperListInputSchema,
} from '@onart/contracts';
import { makeAdapterRegistry } from '@onart/core';
import { makeFakeRecycler } from '@onart/core/testing';
import { stubAdapter } from '@onart/stub';
import { waitFor } from '@onart/contracts/testing';
import { describe, expect, it } from 'vitest';

import { makeSampleImage } from '@onart/infra/testing';

import { startFakeHf } from './testing/fake-hf.ts';
import { hubGet } from './testing/hub-world.ts';
import { noGpu } from './testing/no-gpu.ts';
import { refusalOf } from './testing/refusal.ts';
import { safetensorsBytes } from './testing/safetensors.ts';
import {
  BIREFNET_FLAT_REPO,
  BIREFNET_STOCK_HEADER,
  GATED_CUTOUT_FILE,
  GATED_CUTOUT_ID,
  GATED_CUTOUT_REPO,
  gatedCutoutRepo,
} from './testing/world/helper-repos.ts';
import {
  clientFor,
  downloaderOver,
  eventsOf,
  fakeEngines,
  worldHolder,
} from './testing/studio-world.ts';

import type { DeletionOverrides } from './model-deletion.ts';
import type { FakeRepo } from './testing/fake-hf.ts';
import type { HelperWebOptions } from '@onart/infra';

const holder = worldHolder({ prefix: 'helper-hub' });
holder.use();

const TOKEN = 'hf_test_token_0123456789';
const CUTOUT_ID = 'cutout:birefnet.safetensors';
const WEIGHTS = safetensorsBytes(BIREFNET_STOCK_HEADER);
const repos: FakeRepo[] = [
  { id: BIREFNET_FLAT_REPO, license: 'mit', files: { 'birefnet.safetensors': WEIGHTS } },
];

/** A studio with the one fake repo, no OpenModelDB or GitHub (their `fetch` is refused), and a writable model root. */
const start = async (deletion?: DeletionOverrides, web?: HelperWebOptions) => {
  const kit = holder.get();
  const hf = kit.keep(await startFakeHf({ repos, lists: {} }));
  const root = join(kit.base(), 'models');
  mkdirSync(root, { recursive: true });
  const roots = [{ path: root, readOnly: false }];
  const { studio, client } = await kit.start({
    dataDir: join(kit.base(), 'data'),
    modelsHome: root,
    options: {
      engines: fakeEngines,
      gpu: noGpu,
      adapters: makeAdapterRegistry([stubAdapter]),
      missingFiles: () => Promise.resolve([]),
      models: {
        roots,
        manifests: [],
        postprocess: [
          {
            kind: 'cutout',
            file: 'default.pth',
            source: {
              url: 'https://huggingface.co/x/y/resolve/main/default.pth',
              bytes: 3,
              sha256: 'a'.repeat(64),
              folder: 'background_removal',
            },
          },
        ],
        downloader: downloaderOver(hf.fetch),
      },
      hub: { fetch: hf.fetch, roots, filler: { throttleMs: 0 } },
      helpers: { web: web ?? { fetch: () => Promise.reject(new Error('offline')) } },
      ...(deletion === undefined ? {} : { deletion }),
    },
  });
  return { client, studio, root, hf };
};

const listed = async (client: Awaited<ReturnType<typeof start>>['client']) =>
  (
    await client.helpers.list(
      HelperListInputSchema.parse({ filters: { kind: ['cutout'] }, limit: 50 }),
    )
  ).items;

describe('helpers', () => {
  it('lists the stock BiRefNet by its header, the other sources failing alone, and installs it checked by its hash', async () => {
    const { client, root } = await start();
    // the first answer is the cache as it stands (the seed and the folders); the lists arrive behind it and the event says so
    await waitFor(
      async () => (await listed(client)).some((one) => one.id === CUTOUT_ID),
      'the list behind the first answer',
    );
    const row = (await listed(client)).find((one) => one.id === CUTOUT_ID);
    expect(row).toMatchObject({ kind: 'cutout', state: { state: 'missing' }, removable: false });

    await client.helpers.download({ id: CUTOUT_ID });
    await waitFor(
      async () => (await client.helpers.detail({ id: CUTOUT_ID })).state.state === 'present',
      'the state',
    );

    const file = join(root, 'background_removal', 'birefnet.safetensors');
    expect(readFileSync(file).equals(WEIGHTS)).toBe(true);
    expect(await client.helpers.detail({ id: CUTOUT_ID })).toMatchObject({ removable: true });
  });

  it('takes the preview decoder pick beside the switch for the user only, and an empty pick («Авто») forgets it', async () => {
    const { client } = await start();
    const picked = await client.settings.set({
      previews: { sharp: true, decoder: 'taesdxl_decoder.pth' },
    });
    expect(picked.previews).toEqual({ sharp: true, decoder: 'taesdxl_decoder.pth' });
    expect((await client.settings.set({ previews: { decoder: '' } })).previews).toEqual({
      sharp: true,
    });
  });

  it('sends a hand-placed file to the Recycle Bin on his act only, deletes a downloaded one after its window, and the pick that named it falls back', async () => {
    const recycler = makeFakeRecycler();
    const { client, root, studio } = await start({ windowMs: 5, recycler });
    await client.helpers.download({ id: CUTOUT_ID });
    await waitFor(
      async () => (await client.helpers.detail({ id: CUTOUT_ID })).state.state === 'present',
      'the state',
    );
    const mine = join(root, 'background_removal', 'mine.pth');
    writeFileSync(mine, 'by hand');
    await client.settings.set({ helpers: { cutout: 'birefnet.safetensors' } });
    const target = async () =>
      (await client.models.files())
        .find((one) => one.id === 'cutout')
        ?.files.map((file) => file.name);
    expect(await target()).toEqual(['birefnet.safetensors']);

    const handRow = (await listed(client)).find((one) => one.file === 'mine.pth');
    expect(handRow).toMatchObject({ removable: true, state: { byHand: true } });
    const handId = handRow?.id ?? 'cutout:mine.pth';
    const agent = clientFor(studio.url, {
      [CLIENT_HEADER]: 'cli',
      [CONFIRMED_HEADER]: CONFIRMED_VALUE,
    });
    expect((await refusalOf(agent.helpers.delete({ id: handId }))).code).toBe('FORBIDDEN');
    expect(existsSync(mine)).toBe(true);
    await client.helpers.delete({ id: handId });
    await waitFor(() => recycler.recycled.length === 1, 'the bin');
    expect(existsSync(mine)).toBe(true); // the fake bin only records: the file went home from the hold

    const done = await client.helpers.delete({ id: CUTOUT_ID });
    expect(done.removed).toHaveLength(1);
    // the purge removes the hold, then cleans after the file: the pick is cleared last
    await waitFor(
      async () => (await client.settings.get()).helpers?.cutout === undefined,
      'the purge',
    );
    expect(existsSync(join(root, '.onart-deleted'))).toBe(false);
    expect(existsSync(join(root, 'background_removal', 'birefnet.safetensors'))).toBe(false);
    expect(await target()).toEqual(['default.pth']);
    expect(eventsOf(studio, 'helpers.hub').length).toBeGreaterThan(0);
  });
});

describe('the examples of an OpenModelDB model', () => {
  const LR = 'https://imgsli.com/i/before.png';
  const SR = 'https://imgsli.com/i/after.png';
  const urlOf = (input: string | URL | Request): string =>
    typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

  it('are kept by the list, registered for /hub/images (cached once, as a WebP preview) and shown by the page; a host that is no picture host is never reached', async () => {
    const picture = await makeSampleImage({ format: 'png', width: 640, height: 480, seed: 3 });
    const reached: string[] = [];
    const { client, studio } = await start(undefined, {
      modelsUrl: 'https://openmodeldb.test/models.json',
      fetch: (input) => {
        const url = urlOf(input);
        reached.push(url);
        if (url.endsWith('/models.json')) {
          return Promise.resolve(
            Response.json({
              '4x-Pic': {
                name: '4x Pic',
                scale: 4,
                architecture: 'esrgan',
                images: [
                  { type: 'paired', LR, SR, caption: 'A fox' },
                  { type: 'standalone', url: 'https://evil.test/x.png' },
                ],
                resources: [],
              },
              '4x-Bare': { name: '4x Bare', scale: 4, resources: [] },
            }),
          );
        }
        return Promise.resolve(
          url === LR || url === SR
            ? new Response(picture, { headers: { 'content-type': 'image/png' } })
            : Response.error(),
        );
      },
    });
    const input = HelperListInputSchema.parse({ filters: { kind: ['upscaler'] }, limit: 50 });
    // a list answers from the cache and refreshes behind it: ask until the refresh has brought the models
    await waitFor(
      async () => (await client.helpers.list(input)).items.some((row) => row.name === '4x Pic'),
      'the refresh',
    );
    const items = (await client.helpers.list(input)).items;
    const withPicture = items.find((row) => row.name === '4x Pic');
    expect(items.find((row) => row.name === '4x Bare')?.thumb).toBeUndefined();
    expect(withPicture?.thumb).toMatch(/^\/hub\/images\/[0-9a-f]{32}$/);

    const detail = await client.helpers.detail({ id: withPicture?.id ?? 'upscaler:none.pth' });
    expect(detail.pictures).toHaveLength(1);
    expect(detail.pictures[0]).toMatchObject({
      after: { original: SR },
      before: { original: LR },
      caption: 'A fox',
    });

    const host = `127.0.0.1:${String(studio.port)}`;
    const preview = await hubGet(studio.port, host, `${withPicture?.thumb ?? '/none'}?w=256`);
    expect([preview.status, preview.type]).toEqual([200, 'image/webp']);
    const before = await hubGet(studio.port, host, detail.pictures[0]?.before?.thumb ?? '/none');
    expect([before.status, before.type]).toEqual([200, 'image/png']);
    // one fetch of each picture, and nothing from the host that is not a picture host
    expect(reached.filter((url) => url === SR)).toHaveLength(1);
    expect(reached.some((url) => url.includes('evil.test'))).toBe(false);
  });
});

describe('a gated cut-out repo with and without a token', () => {
  it('lists its file locked and refuses the download with no token, then downloads it, checked by its hash and carrying the token to Hugging Face only, once the token is stored', async () => {
    const { client, root, hf } = await start();
    hf.add([gatedCutoutRepo()]);
    hf.token = TOKEN;
    const row = async () => (await listed(client)).find((one) => one.id === GATED_CUTOUT_ID);
    // the lists arrive behind the first answer
    await waitFor(async () => (await row()) !== undefined, 'the gated row');

    expect((await row())?.needsKey).toBe('huggingface');
    expect(await refusalOf(client.helpers.download({ id: GATED_CUTOUT_ID }))).toMatchObject({
      code: 'CONFLICT',
      data: { reason: 'gated' },
    });
    expect(hf.authed).toEqual([]);

    await client.settings.set({ sourceKeys: { huggingface: TOKEN } });
    await waitFor(async () => (await row())?.needsKey === undefined, 'the row unlocking');

    await client.helpers.download({ id: GATED_CUTOUT_ID });
    await waitFor(
      async () => (await client.helpers.detail({ id: GATED_CUTOUT_ID })).state.state === 'present',
      'the state',
    );
    expect(
      existsSync(join(root, 'background_removal', 'hf', GATED_CUTOUT_REPO, GATED_CUTOUT_FILE)),
    ).toBe(true);
    expect(hf.authed.some((line) => line.includes(`/${GATED_CUTOUT_REPO}/resolve/`))).toBe(true);
  });
});
