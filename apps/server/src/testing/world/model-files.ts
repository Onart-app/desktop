/**
 * The world's model files: the real manifests with every file shrunk by {@link SIZE_DIVISOR} to a few hundred KB of
 * deterministic filler, so a "download" is local and instant and nothing near the real 7 to 17 GB lands on disk. Names,
 * labels, origins and URLs stay the real manifest's; sizes and hashes are the shrunk files'.
 */
import { createHash } from 'node:crypto';

import { ManifestSchema, PREVIEW_DECODER, sourceFileName, variantFileName } from '@onart/contracts';
import { entryFiles, isSeveralFiles } from '@onart/core';
import { HELPER_SEED } from '@onart/infra';
import { stubAdapter } from '@onart/stub';

import { STUB_BASE } from './hub-repos.ts';
import { qwenImage21Adapter } from '../qwen-adapter.ts';

import type { Manifest, ModelSource } from '@onart/contracts';
import type { HelperEntry } from '@onart/core';

/** One model file the fake host serves and the registry pins. */
export interface Blob {
  readonly name: string;
  /** The folder under a model root. */
  readonly folder: string;
  readonly content: Buffer;
  readonly sha256: string;
}

/** The scale from real file sizes to the world's (the size column shows these small numbers). */
const SIZE_DIVISOR = 10_000;

/** The sha256 of `bytes`, hex. */
export const sha256Of = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');

/** Deterministic filler bytes of a name (xorshift): the same name always gives the same file. */
export const filler = (name: string, size: number): Buffer => {
  const out = Buffer.alloc(Math.ceil(size / 4) * 4);
  let seed = createHash('sha256').update(name).digest().readUInt32LE(0) || 1;
  for (let at = 0; at < out.length; at += 4) {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    out.writeUInt32LE(seed >>> 0, at);
  }
  return out.subarray(0, size);
};

/** The size the world serves a file of `bytes` real bytes at. */
export const scaled = (bytes: number): number => Math.max(1024, Math.round(bytes / SIZE_DIVISOR));

/** The real Qwen manifest with every source scaled down to a small file and the BF16 encoder flagged `cpu`. */
export const scaledManifest = (blobs: Map<string, Blob>): Manifest => {
  const real = qwenImage21Adapter.manifest;
  const sources = Object.fromEntries(
    Object.entries(real.sources ?? {}).map(([role, entry]) => [
      role,
      {
        ...entry,
        variants: entry.variants.map((variant) => {
          const name = variantFileName(variant);
          const content = filler(name, scaled(variant.bytes));
          blobs.set(name, { name, folder: entry.folder, content, sha256: sha256Of(content) });
          return {
            ...variant,
            bytes: content.length,
            sha256: sha256Of(content),
            ...(role === 'textEncoder' && variant.id === 'bf16' ? { cpu: true as const } : {}),
          };
        }),
      },
    ]),
  );
  return ManifestSchema.parse({ ...real, sources });
};

/**
 * The helper catalog's own rows over the world's small files: each seed row the model host has a file for answers that file's size and
 * hash (the real seed pins the real files', which the world does not serve), so a helper download here runs, lands or is held.
 */
export const scaledSeed = (blobs: ReadonlyMap<string, Blob>): readonly HelperEntry[] =>
  HELPER_SEED.map((entry) => {
    const blob = blobs.get(entry.file);
    const { fetch } = entry;
    const companions = entry.companions?.map((companion) => {
      const beside = blobs.get(companion.file);
      return beside === undefined || !('url' in companion.fetch)
        ? companion
        : {
            ...companion,
            bytes: beside.content.length,
            sha256: beside.sha256,
            fetch: {
              url: companion.fetch.url,
              bytes: beside.content.length,
              sha256: beside.sha256,
            },
          };
    });
    return blob === undefined || fetch === undefined || !('url' in fetch)
      ? entry
      : {
          ...entry,
          bytes: blob.content.length,
          sha256: blob.sha256,
          fetch: { url: fetch.url, bytes: blob.content.length, sha256: blob.sha256 },
          ...(companions === undefined ? {} : { companions }),
        };
  });

/** The files of the helper models of several files (SeedVR2's model and VAE), shrunk like the others and served by name, each in its own folder. */
export const scaledSeveralFiles = (blobs: Map<string, Blob>): void => {
  for (const entry of HELPER_SEED.filter(isSeveralFiles)) {
    for (const { file, folder, bytes } of entryFiles(entry)) {
      const content = filler(file, scaled(bytes ?? 0));
      blobs.set(file, { name: file, folder, content, sha256: sha256Of(content) });
    }
  }
};

/** The post-processing models (Remacri, the cut-out checkpoint) and the preview decoder, with small files. */
export const scaledPostprocess = (blobs: Map<string, Blob>) => {
  const make = (
    kind: 'upscale-2048' | 'cutout' | typeof PREVIEW_DECODER,
    url: string,
    bytes: number,
    folder: string,
  ) => {
    const name = sourceFileName({ url });
    const content = filler(name, scaled(bytes));
    blobs.set(name, { name, folder, content, sha256: sha256Of(content) });
    const source: ModelSource = { url, bytes: content.length, sha256: sha256Of(content), folder };
    return { kind, file: name, source };
  };
  return [
    make(
      'upscale-2048',
      'https://huggingface.co/FacehugmanIII/4x_foolhardy_Remacri/resolve/cc321d560d74ac924feac463373b8fc4f59fee31/4x_foolhardy_Remacri.pth',
      67_025_055,
      'upscale_models',
    ),
    make(
      'cutout',
      'https://github.com/plemeri/transparent-background/releases/download/1.2.12/ckpt_base.pth',
      367_520_613,
      'background_removal',
    ),
    make(
      PREVIEW_DECODER,
      'https://github.com/madebyollin/taesd/raw/fdbae2df989db95761f482efb8977e1182fb68d2/taeqi2_1_decoder.pth',
      15_314_938,
      'vae_approx',
    ),
  ];
};

/**
 * The stub model with a hub base, so the stub path can take a LoRA from the fake. With `grid` the stub draws in that grid
 * (its `multipleOf`), so a frame off a coarse grid is drawn in a box and cut on save with no GPU.
 */
export const stubWithHub = (grid?: number): Manifest => {
  const { loras, limits } = stubAdapter.manifest;
  if (loras === undefined) {
    throw new Error('the stub model takes no LoRAs');
  }
  return {
    ...stubAdapter.manifest,
    loras: { ...loras, hub: { baseModels: [STUB_BASE] } },
    ...(grid === undefined || limits === undefined
      ? {}
      : { limits: { ...limits, multipleOf: grid } }),
  };
};
