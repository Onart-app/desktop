/**
 * The download list names its files: `models.downloads` carries `title`, the name the catalog row of a LoRA, a GGUF repo or a helper
 * model shows, so the top bar's list reads «Ink XL, LoRA для …» and not a repo id or a file stem. Temp roots and fakes only.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { HubListSchema } from '@onart/contracts';
import { makeAdapterRegistry } from '@onart/core';
import { waitFor } from '@onart/contracts/testing';
import { stubAdapter } from '@onart/stub';
import { describe, expect, it } from 'vitest';

import { makeSampleImage } from '@onart/infra/testing';

import { startFakeHf } from './testing/fake-hf.ts';
import { QWEN_REPO } from './testing/fake-hf-gguf.ts';
import { filledList, QWEN, startHub, useHubWorld } from './testing/hub-world.ts';
import { stubHeader } from './testing/lora-headers.ts';
import { startLlm, useLlmWorld } from './testing/llm-world.ts';
import { noGpu } from './testing/no-gpu.ts';
import { safetensorsBytes } from './testing/safetensors.ts';
import { downloaderOver, fakeEngines, worldHolder } from './testing/studio-world.ts';

import type { FakeCivitaiModel } from './testing/fake-civitai.ts';

useHubWorld();
useLlmWorld();
const helperKit = worldHolder({ prefix: 'downloads-titles' });
helperKit.use();

const KEY = 'civ_test_key_0123456789';
const INK_FILE = 'ink_xl.safetensors';
const BIG = { repo: 'acme/big-qwen', path: 'big.safetensors' } as const;
const GGUF = 'Qwen3.5-4B-Q4_K_M.gguf';

/** One Civitai model whose name is not its repo id (`civitai/101`). */
const civitaiModels = async (): Promise<FakeCivitaiModel[]> => [
  {
    id: 101,
    name: 'Ink XL',
    base: 'SDXL 1.0',
    downloads: 900,
    trainedWords: ['inkwash'],
    files: [{ name: INK_FILE, bytes: safetensorsBytes(stubHeader(), 'ink') }],
    pictures: [{ bytes: await makeSampleImage({ format: 'png', width: 64, height: 64, seed: 3 }) }],
  },
];

describe('the title of a download in models.downloads', () => {
  it('names a LoRA by its catalog row: a Hugging Face repo by its name, a Civitai file by its model’s name', async () => {
    const h = await startHub({
      civitai: { models: await civitaiModels(), key: KEY, bases: ['SDXL 1.0'] },
    });
    await h.client.settings.set({ sourceKeys: { civitai: KEY } });
    await filledList(h);
    HubListSchema.parse(await h.client.loras.hubList({ model: 'stub', limit: 100 }));
    // the first file holds the chain, so the Civitai file stands behind it, queued
    h.hf.hold.add(`${BIG.repo}/${BIG.path}`);

    await h.client.loras.download({ model: QWEN, ...BIG });
    await h.client.loras.download({
      model: 'stub',
      repo: 'civitai/101',
      path: `1010/${INK_FILE}`,
    });

    expect((await h.client.models.downloads()).downloads).toMatchObject([
      {
        catalog: 'loras',
        repo: BIG.repo,
        title: 'big-qwen',
        model: QWEN,
        modelName: 'Qwen-Image 2.1',
      },
      {
        catalog: 'loras',
        repo: 'civitai/101',
        title: 'Ink XL',
        model: 'stub',
        modelName: stubAdapter.manifest.label,
        state: 'queued',
      },
    ]);
  });

  it('says the queue’s figure of a LoRA repo’s run on its list row, the one «Завантаження» says', async () => {
    const h = await startHub();
    await filledList(h);
    // the body stops after its first half, so the figure holds still between the two reads
    h.hf.holdStill.add(`${BIG.repo}/${BIG.path}`);

    await h.client.loras.download({ model: QWEN, ...BIG });
    await waitFor(async () => {
      const [first] = (await h.client.models.downloads()).downloads;
      return (
        first !== undefined && first.total > 0 && first.received === Math.floor(first.total / 2)
      );
    }, 'the first half of the file');

    const [file] = (await h.client.models.downloads()).downloads;
    const row = (await h.client.loras.hubList({ model: QWEN, limit: 100 })).items.find(
      (one) => one.repo === BIG.repo,
    );
    expect(row?.download).toEqual(file?.run);
  });

  it('keeps the name of a LoRA whose download failed, as the catalog shows it', async () => {
    const h = await startHub({
      civitai: { models: await civitaiModels(), key: KEY, bases: ['SDXL 1.0'] },
    });
    await h.client.settings.set({ sourceKeys: { civitai: 'civ_wrong_key_9876543210' } });
    await h.client.loras.hubList({ model: 'stub', limit: 100 });

    await h.client.loras.download({ model: 'stub', repo: 'civitai/101', path: `1010/${INK_FILE}` });
    await waitFor(
      async () => (await h.client.models.endedDownloads()).failed.length > 0,
      'the refusal',
    );

    expect((await h.client.models.endedDownloads()).failed).toMatchObject([
      {
        catalog: 'loras',
        repo: 'civitai/101',
        title: 'Ink XL',
        model: 'stub',
        modelName: stubAdapter.manifest.label,
      },
    ]);
  });

  it('names a GGUF file by the name its repo has in the catalog', async () => {
    const h = await startLlm();
    await h.client.llm.hubList({});
    h.hf.hold.add(`${QWEN_REPO}/${GGUF}`);

    await h.client.llm.download({ repo: QWEN_REPO, path: GGUF });

    expect((await h.client.models.downloads()).downloads).toMatchObject([
      { catalog: 'llm', repo: QWEN_REPO, path: GGUF, title: 'Qwen3.5-4B-GGUF' },
    ]);
  });

  it('says the queue’s figure of the whole run on the repo’s row, a file of it that landed counted, the same as the list of downloads', async () => {
    const h = await startLlm({ qwen: false });
    await h.client.llm.hubList({});
    // the projector's body stops after its first half, so the figure holds still between the two reads
    h.hf.holdStill.add(`${QWEN_REPO}/mmproj-F16.gguf`);

    await h.client.llm.download({ repo: QWEN_REPO, path: GGUF });
    await h.client.llm.download({ repo: QWEN_REPO, path: 'mmproj-F16.gguf' });
    // the quant landed (its bytes are in the figure) and the projector has its half: only it is on the chain now
    await waitFor(async () => {
      const rows = (await h.client.models.downloads()).downloads;
      const [only] = rows;
      return (
        rows.length === 1 &&
        only?.state === 'downloading' &&
        only.total > 0 &&
        only.received === Math.floor(only.total / 2)
      );
    }, 'the quant landed and the projector has its first half');

    const [file] = (await h.client.models.downloads()).downloads;
    const row = (await h.client.llm.hubList({})).items.find((one) => one.repo === QWEN_REPO);
    expect(file?.run.received).toBeGreaterThan(0);
    expect(row?.download).toEqual(file?.run);
    // the repo's figure holds the landed quant: the projector's own bytes are fewer than its total
    expect(file?.run.total).toBeGreaterThan(file?.total ?? 0);
  });

  it('names a helper model by the name its list row shows', async () => {
    const kit = helperKit.get();
    const repo = 'Comfy-Org/BiRefNet';
    const id = 'cutout:birefnet.safetensors';
    const weights = safetensorsBytes({
      'bb.layers.1.blocks.0.attn.relative_position_index': {
        dtype: 'I64',
        shape: [1],
        data_offsets: [0, 0],
      },
      'bb.patch_embed.proj.weight': { dtype: 'F32', shape: [192, 3, 4, 4], data_offsets: [0, 0] },
    });
    const hf = kit.keep(
      await startFakeHf({
        repos: [{ id: repo, license: 'mit', files: { 'birefnet.safetensors': weights } }],
        lists: {},
      }),
    );
    const root = join(kit.base(), 'models');
    mkdirSync(root, { recursive: true });
    const roots = [{ path: root, readOnly: false }];
    const { client } = await kit.start({
      dataDir: join(kit.base(), 'data'),
      modelsHome: root,
      options: {
        engines: fakeEngines,
        gpu: noGpu,
        adapters: makeAdapterRegistry([stubAdapter]),
        missingFiles: () => Promise.resolve([]),
        models: { roots, manifests: [], postprocess: [], downloader: downloaderOver(hf.fetch) },
        hub: { fetch: hf.fetch, roots, filler: { throttleMs: 0 } },
        helpers: { web: { fetch: () => Promise.reject(new Error('offline')) } },
      },
    });
    await waitFor(
      async () => (await client.helpers.list({})).items.some((row) => row.id === id),
      'the lists the catalog answers from',
    );
    const row = (await client.helpers.list({})).items.find((one) => one.id === id);
    hf.hold.add(`${repo}/birefnet.safetensors`);

    await client.helpers.download({ id });
    // the folder and the `.part` are the job's: the list says `downloading` when the job starts, before it has made the folder,
    // so the signal is the `.part` itself, written from the held body's first half
    const part = join(root, 'background_removal', 'birefnet.safetensors.part');
    await waitFor(
      async () =>
        existsSync(part) &&
        (await client.models.downloads()).downloads.some(
          (file) => file.catalog === 'helpers' && file.state === 'downloading',
        ),
      'the body',
    );

    expect((await client.models.downloads()).downloads).toMatchObject([
      { catalog: 'helpers', id, title: row?.name },
    ]);
    expect(row?.name).toBeTruthy();

    // stopped, its `.part` is a stopped row named the same way
    await client.helpers.cancel({ id });
    await waitFor(
      async () => (await client.models.downloads()).downloads.length === 0,
      'the stop to leave the list',
    );
    // the stop may take its own folder away with it: the leftover is laid down whole
    mkdirSync(dirname(part), { recursive: true });
    writeFileSync(part, Buffer.alloc(7, 1));
    expect((await client.models.endedDownloads()).leftovers).toMatchObject([
      { catalog: 'helpers', id, title: row?.name },
    ]);
  });
});
