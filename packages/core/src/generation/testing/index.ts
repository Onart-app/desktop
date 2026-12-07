// The generation module's fakes: a fake adapter, scripted seeds and the sources the fake model uses.

import { jobImages, ManifestSchema } from '@onart/contracts';

import type { AreaPictures, KeptAreaPictures } from '../application/area-pictures.ts';
import type { SeedSource } from '../application/ports.ts';
import type {
  FrameId,
  Manifest,
  ManifestLoras,
  ModelAdapter,
  ModelRoleSources,
  ResolvedJob,
} from '@onart/contracts';

const COMMIT = 'a'.repeat(40);
const SHA = (digit: string): string => digit.repeat(64);

/**
 * The files of a fake model with quants, pinned like a real manifest's but with made-up repos and tiny
 * sizes: a diffusion role with `int8` (default), `bf16` and a community `int4`; a text encoder with `int8`
 * (default) and `bf16` (the one with `cpu`); a one-variant `vae`. Pass it as `makeFakeAdapter`'s `sources`.
 */
export const FAKE_SOURCES: Readonly<Record<string, ModelRoleSources>> = {
  diffusion: {
    folder: 'diffusion_models',
    default: 'int8',
    variants: [
      {
        id: 'bf16',
        label: 'BF16',
        url: `https://huggingface.co/test/fake/resolve/${COMMIT}/diffusion_models/fake_bf16.safetensors`,
        bytes: 400,
        sha256: SHA('b'),
        origin: 'official',
      },
      {
        id: 'int8',
        label: 'INT8',
        url: `https://huggingface.co/test/fake/resolve/${COMMIT}/diffusion_models/fake_int8.safetensors`,
        bytes: 200,
        sha256: SHA('8'),
        origin: 'official',
      },
      {
        id: 'int4',
        label: 'INT4',
        url: `https://huggingface.co/test-community/fake-int4/resolve/${COMMIT}/diffusion_models/fake_int4.safetensors`,
        bytes: 100,
        sha256: SHA('4'),
        origin: 'community',
      },
    ],
  },
  textEncoder: {
    folder: 'text_encoders',
    default: 'int8',
    variants: [
      {
        id: 'bf16',
        label: 'BF16',
        url: `https://huggingface.co/test/fake/resolve/${COMMIT}/text_encoders/fake_te_bf16.safetensors`,
        bytes: 300,
        sha256: SHA('c'),
        origin: 'official',
        cpu: true,
      },
      {
        id: 'int8',
        label: 'INT8',
        url: `https://huggingface.co/test/fake/resolve/${COMMIT}/text_encoders/fake_te_int8.safetensors`,
        bytes: 150,
        sha256: SHA('d'),
        origin: 'official',
      },
    ],
  },
  vae: {
    folder: 'vae',
    default: 'bf16',
    variants: [
      {
        id: 'bf16',
        label: 'BF16',
        url: `https://huggingface.co/test/fake/resolve/${COMMIT}/vae/fake_vae.safetensors`,
        bytes: 50,
        sha256: SHA('e'),
        origin: 'official',
      },
    ],
  },
};

/**
 * The manifest of the fake model: a Qwen-like shape (a firstRef edit, an img2img, an inpaint sized by its base, a negative
 * that needs cfg > 1, transparency by prompt) with its own names, so core tests exercise the
 * resolver without any real adapter (core never names a real model).
 */
const fakeManifest = (
  loras?: ManifestLoras,
  sources?: Readonly<Record<string, ModelRoleSources>>,
): Manifest =>
  ManifestSchema.parse({
    id: 'fake-model',
    version: '2.0.0',
    label: 'Fake model',
    short: 'fake',
    engine: 'fake',
    license: { name: 'test', commercial: 'yes' },
    modes: {
      t2i: { label: 'Text to image' },
      edit: { label: 'Edit', refs: { min: 1, max: 2 }, size: 'firstRef', grid: 32, boxes: 3 },
      img2img: { label: 'Image to image', strength: 0.5 },
      inpaint: { label: 'Edit an area', mask: true, refs: { min: 0, max: 2 }, size: 'init' },
    },
    features: { negative: 'cfg>1', transparent: 'prompt', seed: true },
    limits: { minSide: 64, maxSide: 1024, multipleOf: 8 },
    defaults: { steps: 10, cfg: 1, cfgWithNegative: 2, sampler: 'euler', scheduler: 'simple' },
    profiles: {
      sketch: { longSide: 256, steps: 5 },
      standard: { longSide: 512 },
      detail: { longSide: 1024, steps: 20 },
    },
    dialect: { transparent: { prefix: '[rgba] ', suffix: ' [/rgba]' } },
    advanced: { steps: [1, 40], cfg: [1, 8, 0.5] },
    ...(loras === undefined ? {} : { loras }),
    ...(sources === undefined ? {} : { sources }),
  });

/**
 * An adapter for the fake model: its job is the resolved job itself, `inputs` the images.
 * With `loras` the fake model takes LoRAs by that block; with `sources` (e.g. {@link FAKE_SOURCES}) it
 * has files in variants, and `payload.files` is the job's own, so a test sees which variant ran.
 */
export const makeFakeAdapter = (
  loras?: ManifestLoras,
  sources?: Readonly<Record<string, ModelRoleSources>>,
): ModelAdapter => {
  const manifest = fakeManifest(loras, sources);
  return {
    manifest,
    buildJob: (job: ResolvedJob) => ({
      jobId: job.jobId,
      engine: manifest.engine,
      payload: { ...job },
      inputs: jobImages(job).map((image) => ({
        name: `${image.sha256}.png`,
        sha256: image.sha256,
        source: image.path,
      })),
    }),
  };
};

/** A `SeedSource` that gives `values` in order, then counts on from the last one. */
export const makeScriptedSeeds = (...values: number[]): SeedSource => {
  let at = 0;
  return {
    next: () => {
      const value = values[at] ?? (values.at(-1) ?? 0) + (at - values.length + 1);
      at += 1;
      return value;
    },
  };
};

/**
 * An adapter for a remote model `id`: no files, no parts, its engine kind the same `id` and its manifest's `remote` block naming a
 * provider. Its job is the resolved job itself, as {@link makeFakeAdapter}'s.
 */
export const makeFakeRemoteAdapter = (id = 'fake-remote', provider = 'fal'): ModelAdapter => {
  const local = makeFakeAdapter();
  const manifest = ManifestSchema.parse({
    id,
    version: '1.0.0',
    label: 'Fake remote model',
    short: 'remote',
    engine: id,
    license: { name: 'test', commercial: 'yes' },
    modes: { t2i: { label: 'Text to image' } },
    features: { negative: false, transparent: false, seed: true },
    limits: { minSide: 64, maxSide: 2048, multipleOf: 8 },
    defaults: { steps: 10, cfg: 1 },
    profiles: {
      sketch: { longSide: 256 },
      standard: { longSide: 512 },
      detail: { longSide: 1024 },
    },
    remote: { provider, endpoint: 'fake/remote' },
  });
  return { manifest, buildJob: (job) => ({ ...local.buildJob(job), engine: manifest.engine }) };
};

/** What the in-memory store of area pictures did, for assertions. */
export interface MemoryAreaPictures extends AreaPictures {
  /** The pictures kept per frame, as the store lists them. */
  readonly kept: Map<FrameId, KeptAreaPictures>;
}

/** An in-memory {@link AreaPictures}: `keep` records the pictures as the frame's, each at a path of its own under `E:\areas`. */
export const makeMemoryAreaPictures = (): MemoryAreaPictures => {
  const kept = new Map<FrameId, KeptAreaPictures>();
  return {
    kept,
    keep: (frameId, jobId, pictures) => {
      kept.set(frameId, {
        jobId,
        pictures: pictures.map(({ pass, area, role, box }, index) => ({
          pass,
          area,
          role,
          box,
          path: `E:\\areas\\${frameId}\\${String(index)}.png`,
        })),
      });
      return Promise.resolve();
    },
    list: (frameId) => Promise.resolve(kept.get(frameId) ?? { pictures: [] }),
  };
};
