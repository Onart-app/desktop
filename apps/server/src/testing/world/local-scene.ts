/**
 * The `local` scene: model files the user dropped into the folders. The catalog starts from the shipped entries, two of them
 * made to carry the signatures of the made-up headers below, so a whole checkpoint and a bare file read their family from the file; a whole file
 * of no family runs on the generic graph, a bare one of no family and a part of a multi-file model are rows with their reason, and so are a
 * text encoder, a quant layout the engine cannot read and a GGUF (its family read from its tensors, the engine's pack not yet there); a bare
 * file whose signature is a checkpoint family's runs on it. The files are
 * written the way the user drops them (into the first root's folders) and the scene waits for the catalog to list them, the whole ones counted.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { TEMPLATE_ENTRIES } from '@onart/comfy-template';
import { readFileHeader, withSignature } from '@onart/core';
import { ggufBytes } from '@onart/core/testing';
import { waitFor } from '@onart/contracts/testing';

import { safetensorsBytes } from '../safetensors.ts';

import type { TemplateEntry } from '@onart/contracts';
import type { World } from './world.ts';

const tensor = (shape: number[]) => ({ dtype: 'F16', shape, data_offsets: [0, 0] });
const blocks = (prefix: string, key: string, width: number) =>
  Object.fromEntries(
    [1, 2, 3, 4, 5, 6].map((at) => [`${prefix}${key}${String(at)}.weight`, tensor([width, width])]),
  );

/** A checkpoint of a made-up UNet family: its diffusion part under the engine's prefix, a VAE and an encoder. */
export const whole = (width: number) => ({
  ...blocks('model.diffusion_model.', 'unet_block_', width),
  'first_stage_model.w': tensor([1]),
  'cond_stage_model.w': tensor([1]),
});
/** A bare diffusion file of a made-up transformer family. */
export const bare = (width: number) => blocks('', 'double_blocks.0.attn_', width);

/** A text encoder alone. */
export const encoder = () => ({
  'encoder.block.0.layer.0.SelfAttention.q.weight': tensor([8, 8]),
  'shared.weight': tensor([16, 8]),
});
/** A diffusion file in a quant layout the engine has no loader for. */
export const torchao = () => ({
  'double_blocks.0.attn_1.weight_qdata': tensor([2, 2]),
  'double_blocks.0.attn_1._weight_qdata': tensor([2, 2]),
});

/** The family a whole file is read as, the one a bare file is, and the checkpoint family a bare-shaped file runs on by its signature: entries of the shipped catalog. */
const FAMILY_WHOLE = 'sdxl-base';
const FAMILY_BARE = 'flux1-dev';
const FAMILY_BARE_CHECKPOINT = 'sd35-large';

const signatureOf = (header: unknown) => {
  const read = readFileHeader(header);
  if (read === undefined) {
    throw new Error('the made-up header reads as no model');
  }
  return read.signature;
};

/** The shipped entries, with the signatures of the made-up headers on the two families the scene's files are read as. */
export const LOCAL_SEED: readonly TemplateEntry[] = TEMPLATE_ENTRIES.map((entry) =>
  entry.manifest.id === FAMILY_WHOLE
    ? withSignature(entry, signatureOf(whole(2)))
    : entry.manifest.id === FAMILY_BARE
      ? withSignature(entry, signatureOf(bare(2)))
      : entry.manifest.id === FAMILY_BARE_CHECKPOINT
        ? withSignature(entry, signatureOf(bare(4)))
        : entry,
);

/** The files the scene drops: folder, name and header. */
const FILES = [
  ['checkpoints', 'Dream Finetune v3.safetensors', whole(2)],
  ['diffusion_models', 'flux_finetune_fp8.safetensors', bare(2)],
  ['checkpoints', 'odd merge.safetensors', whole(3)],
  ['unet', 'unknown_bare.safetensors', bare(3)],
  ['checkpoints', 'long model-00001-of-00002.safetensors', whole(2)],
  ['diffusion_models', 't5xxl_fp8.safetensors', encoder()],
  ['diffusion_models', 'flux_torchao.safetensors', torchao()],
  ['checkpoints', 'bare_checkpoint_family.safetensors', bare(4)],
] as const;

/** A GGUF of the bare family's tensors (no weight): the dimensions are ggml's, the reverse of the header's. */
const GGUF = ggufBytes([['general.architecture', { str: 'flux' }]], {
  tensors: Object.keys(bare(2)).map((name) => ({ name, dims: [2, 2] })),
});

/** The scene: drops the files and waits for the catalog to list each as a row of its own and for the whole ones to be counted. */
export const localScene = async (world: World): Promise<void> => {
  for (const [folder, name, header] of FILES) {
    const path = join(world.modelsHome, folder, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, safetensorsBytes(header, 'weights'.repeat(2000)));
  }
  writeFileSync(join(world.modelsHome, 'diffusion_models', 'flux_finetune_Q4_0.gguf'), GGUF);
  await waitFor(
    async () => {
      const { items } = await world.client.models.catalog({ filters: { memory: 'all' } });
      return items.filter((item) => item.local !== undefined).length === FILES.length + 1;
    },
    'the dropped files to be listed',
    { stepMs: 100 },
  );
  await waitFor(
    async () => {
      const listed = (await world.client.models.list()).map((model) => model.id);
      const { items } = await world.client.models.catalog({ filters: { memory: 'all' } });
      return items
        .filter((item) => item.local !== undefined && item.unbuilt === undefined)
        .every((item) => listed.includes(item.id) || item.installed !== 'complete');
    },
    'the whole files to be counted',
    { stepMs: 100 },
  );
};
