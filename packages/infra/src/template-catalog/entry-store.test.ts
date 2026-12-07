import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeEntryStore } from './entry-store.ts';

let dir = '';

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'entry-store-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const row = (id: string, extra: object = {}): object => ({
  id,
  template: `t_${id}`,
  title: id,
  reason: 'why',
  ...extra,
});

describe('the unbuilt list of catalog.json', () => {
  it('reads a row of the old format without a cause, and keeps one that has it', async () => {
    const cause = { code: 'shape', node: 'KSampler' };
    await writeFile(
      join(dir, 'catalog.json'),
      JSON.stringify({ unbuilt: [row('old'), row('new', { cause })] }),
    );
    const { unbuilt } = await makeEntryStore({ dir }).read();
    expect(unbuilt).toEqual([row('old'), row('new', { cause })]);
  });

  it('keeps a row whose cause a newer studio wrote in a code this one lacks, as a shape', async () => {
    await writeFile(
      join(dir, 'catalog.json'),
      JSON.stringify({ unbuilt: [row('odd', { cause: { code: 'from-the-future' } })] }),
    );
    const { unbuilt } = await makeEntryStore({ dir }).read();
    expect(unbuilt.map((one) => one.id)).toEqual(['odd']);
    expect(unbuilt[0]?.cause).toEqual({ code: 'shape' });
  });
});

const HASH = 'c'.repeat(64);

/** The smallest entry that is valid: one text-to-image mode on a checkpoint-like graph with one file. */
const entry = (): Record<string, unknown> => ({
  manifest: {
    id: 'toy',
    version: '1.0.0',
    label: 'Toy',
    engine: 'comfy',
    license: { name: 'MIT', commercial: 'yes' },
    modes: { t2i: { label: 'Text to image' } },
    features: { negative: false, transparent: false, seed: true },
    limits: { minSide: 64, maxSide: 2048, multipleOf: 16 },
    defaults: { steps: 20, cfg: 5, sampler: 'euler', scheduler: 'normal' },
    profiles: {
      sketch: { longSide: 512, steps: 20 },
      standard: { longSide: 1024, steps: 20 },
      detail: { longSide: 2048, steps: 20 },
    },
    advanced: { steps: [1, 50], cfg: [1, 10, 0.5], sampler: ['euler'], scheduler: ['normal'] },
    sources: {
      diffusion: {
        folder: 'diffusion_models',
        default: 'bf16',
        variants: [
          {
            id: 'bf16',
            label: 'BF16',
            url: `https://huggingface.co/Owner/repo/resolve/${'a'.repeat(40)}/m.safetensors`,
            bytes: 1000,
            sha256: '1'.repeat(64),
            origin: 'official',
          },
        ],
      },
    },
    catalog: {
      source: 'template',
      template: {
        package: 'comfyui-workflow-templates',
        version: '0.11.82',
        name: 'toy',
        sha256: 'b'.repeat(64),
      },
      maker: 'Maker',
      description: 'A toy.',
      rank: 1,
      defaultsSource: 'template',
    },
  },
  graph: {
    '1': { class_type: 'UNETLoader', inputs: { unet_name: 'x.safetensors' } },
    '10': { class_type: 'CLIPTextEncode', inputs: { text: 'sample' } },
    '12': {
      class_type: 'KSampler',
      inputs: {
        seed: 0,
        steps: 9,
        cfg: 3,
        sampler_name: 'euler',
        scheduler: 'normal',
        latent_image: ['13', 0],
      },
    },
    '13': { class_type: 'EmptySD3LatentImage', inputs: { width: 512, height: 512, batch_size: 1 } },
    '15': { class_type: 'SaveImage', inputs: { images: ['12', 0], filename_prefix: 'sample' } },
  },
  bindings: {
    output: '15',
    positive: { node: '10', input: 'text' },
    seed: { node: '12', input: 'seed' },
    steps: { node: '12', input: 'steps' },
    cfg: { node: '12', input: 'cfg' },
    sampler: { node: '12', input: 'sampler_name' },
    scheduler: { node: '12', input: 'scheduler' },
    size: [{ node: '13', width: 'width', height: 'height', batch: 'batch_size' }],
    files: { diffusion: { node: '1', input: 'unet_name' } },
  },
  graphSha256: HASH,
});

const writeEntry = async (content: unknown): Promise<void> => {
  await mkdir(join(dir, 'toy'), { recursive: true });
  await writeFile(join(dir, 'toy', `${HASH}.json`), JSON.stringify(content));
};

describe('the entry files', () => {
  it('lists an entry a newer studio wrote with keys this one does not know, at its top and in its manifest', async () => {
    const stored = entry();
    await writeEntry({
      ...stored,
      recipe: { kind: 'future' },
      manifest: { ...(stored.manifest as object), newer: true },
    });
    const { entries } = await makeEntryStore({ dir }).read();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toEqual(stored);
  });

  it('skips an entry whose known key holds a wrong value, unknown keys or not', async () => {
    await writeEntry({ ...entry(), graphSha256: 'not-a-hash', recipe: 1 });
    expect((await makeEntryStore({ dir }).read()).entries).toEqual([]);
  });
});
