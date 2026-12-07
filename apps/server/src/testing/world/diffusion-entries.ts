/**
 * The made-up models of the «Дифузія» catalog in the test world: five catalog entries built from the shipped
 * Z-Image-Turbo entry (its real graph, its bindings, its parameter ranges) with files small enough to serve (1 to 4 MiB), whose
 * `catalog.memory.activationMb` puts them in the tiers of a 12 GB GPU with 64 GB of RAM (B = 10 752 MiB, B + R = 43 520 MiB).
 * Their files are real bytes the fake model host serves, so a download, the presence look and a fake-ComfyUI job all run for
 * real; nothing here runs a template graph on a GPU. Also the card repos of the fake Hugging Face (README and pictures).
 */
import { ManifestSchema } from '@onart/contracts';
import { makeTemplateAdapter, TEMPLATE_ENTRIES, templateThumb } from '@onart/comfy-template';
import { makeSampleImage } from '@onart/infra/testing';

import { filler, sha256Of } from './model-files.ts';

import type { Manifest, ModelAdapter } from '@onart/contracts';
import type { FakeRepo } from '../fake-hf.ts';
import type { Blob } from './model-files.ts';

const MIB = 1024 * 1024;
const KIB = 1024;

/** The shipped entry the made-up ones copy: a real graph with the three roles (diffusion, text encoder, VAE). */
const BASE_ID = 'z-image-turbo';

/** The made-up red model (Dusk Giant), the one the download presets and tests queue. */
export const DUSK_MODEL = 'world-dusk';

/** One made-up model. Sizes are bytes of files that exist; `activationMb` is what puts it in its tier. */
interface Spec {
  readonly id: string;
  readonly label: string;
  readonly maker: string;
  readonly params: string;
  readonly rank: number;
  readonly date: string;
  readonly commercial: 'yes' | 'restricted';
  readonly activationMb: number;
  /** Diffusion files, the first the default. */
  readonly diffusion: readonly { id: string; label: string; bytes: number }[];
  /** The text encoder and the VAE are files the model shares with the other `shared` model (one file each); else they are its own. */
  readonly shared?: true;
  /** The card repo of the model, if it has one. */
  readonly card?: string;
}

/** The entries, in the order of their `rank`. Green: Aurora and Borealis (its BF16 is yellow), yellow: Cirrus, red: Dusk. */
const SPECS: readonly Spec[] = [
  {
    id: 'world-aurora',
    label: 'Aurora Sketch',
    maker: 'Aurora Labs',
    params: '3B',
    rank: 1,
    date: '2026-09-02',
    commercial: 'yes',
    activationMb: 4000,
    diffusion: [{ id: 'bf16', label: 'BF16', bytes: MIB }],
    shared: true,
    card: 'world-labs/aurora-sketch',
  },
  {
    id: 'world-borealis',
    label: 'Borealis XL',
    maker: 'Borealis AI',
    params: '6B',
    rank: 2,
    date: '2026-07-18',
    commercial: 'yes',
    activationMb: 10_750,
    diffusion: [
      { id: 'bf16', label: 'BF16', bytes: 4 * MIB },
      { id: 'fp8', label: 'FP8', bytes: MIB },
    ],
    shared: true,
    card: 'world-labs/borealis-xl',
  },
  {
    id: 'world-cirrus',
    label: 'Cirrus Large',
    maker: 'Cirrus Studio',
    params: '12B',
    rank: 3,
    date: '2026-05-30',
    commercial: 'yes',
    activationMb: 20_000,
    diffusion: [{ id: 'bf16', label: 'BF16', bytes: MIB }],
    card: 'world-labs/cirrus-large',
  },
  {
    id: DUSK_MODEL,
    label: 'Dusk Giant',
    maker: 'Dusk Research',
    params: '48B',
    rank: 4,
    date: '2026-03-11',
    commercial: 'yes',
    activationMb: 50_000,
    diffusion: [{ id: 'bf16', label: 'BF16', bytes: MIB }],
    card: 'world-labs/dusk-giant',
  },
  {
    id: 'world-ember',
    label: 'Ember Pro',
    maker: 'Ember Works',
    params: '24B',
    rank: 5,
    date: '2026-01-25',
    commercial: 'restricted',
    activationMb: 6000,
    diffusion: [{ id: 'bf16', label: 'BF16', bytes: MIB }],
  },
];

/** The file name of a made-up model's diffusion variant (what a preset holds or puts on disk). */
export const diffusionFileName = (id: string, variant = 'bf16'): string =>
  `${id.replace('world-', 'world_')}_${variant}.safetensors`;

/** The names of a model's text encoder and VAE files: the two `shared` models name the same ones. */
const sideFileName = (spec: Spec, kind: 'encoder' | 'vae'): string =>
  `world_${spec.shared === true ? 'shared' : spec.id.replace('world-', '')}_${kind}.safetensors`;

const COMMIT = 'b'.repeat(40);

/** A source URL on a repo the fake Hugging Face does not hold: the model host serves the file by its last path segment. */
const url = (folder: string, name: string): string =>
  `https://huggingface.co/Comfy-Org/world_models/resolve/${COMMIT}/split_files/${folder}/${name}`;

/** One pinned variant over a file that exists. */
const variantOf = (
  blobs: Map<string, Blob>,
  file: { folder: string; name: string; bytes: number },
  variant: { id: string; label: string },
) => {
  const { folder, name, bytes } = file;
  const { id, label } = variant;
  const content = filler(name, bytes);
  blobs.set(name, { name, folder, content, sha256: sha256Of(content) });
  return {
    id,
    label,
    url: url(folder, name),
    bytes,
    sha256: sha256Of(content),
    origin: 'official',
  };
};

/** The manifest of one made-up model: the base entry's, with its own files, licence, tier and catalog block. */
const manifestOf = (base: Manifest, spec: Spec, blobs: Map<string, Blob>): Manifest => {
  const { catalog } = base;
  if (catalog?.template === undefined) {
    throw new Error(`${BASE_ID} is no template entry`);
  }
  return ManifestSchema.parse({
    ...base,
    id: spec.id,
    version: '1.0.0',
    label: spec.label,
    short: spec.id.replace('world-', ''),
    // a made-up model names no base for its LoRAs: its list is a search for its name
    ...(base.loras === undefined ? {} : { loras: { ...base.loras, hub: undefined } }),
    license: {
      name: spec.commercial === 'yes' ? 'Apache License 2.0' : 'Research licence (made up)',
      commercial: spec.commercial,
      note: 'A made-up model of the test world.',
    },
    sources: {
      diffusion: {
        folder: 'diffusion_models',
        default: spec.diffusion[0]?.id,
        variants: spec.diffusion.map((one) =>
          variantOf(
            blobs,
            {
              folder: 'diffusion_models',
              name: diffusionFileName(spec.id, one.id),
              bytes: one.bytes,
            },
            one,
          ),
        ),
      },
      textEncoder: {
        folder: 'text_encoders',
        default: 'bf16',
        variants: [
          variantOf(
            blobs,
            { folder: 'text_encoders', name: sideFileName(spec, 'encoder'), bytes: 512 * KIB },
            { id: 'bf16', label: 'BF16' },
          ),
        ],
      },
      vae: {
        folder: 'vae',
        default: 'base',
        variants: [
          variantOf(
            blobs,
            { folder: 'vae', name: sideFileName(spec, 'vae'), bytes: 256 * KIB },
            { id: 'base', label: 'Base' },
          ),
        ],
      },
    },
    catalog: {
      ...catalog,
      template: { ...catalog.template, name: spec.id },
      ...(spec.card === undefined ? { card: undefined } : { card: spec.card }),
      maker: spec.maker,
      params: spec.params,
      description: `${spec.label} is a made-up model of the test world: it runs on the fake ComfyUI and never on a GPU.`,
      rank: spec.rank,
      date: spec.date,
      memory: { activationMb: spec.activationMb },
    },
  });
};

/** What the world needs of the made-up models. */
export interface DiffusionEntries {
  /** One adapter each (the shipped graph, the made-up manifest), in rank order. */
  readonly adapters: readonly ModelAdapter[];
  /** The made-up models' thumbnail bytes, else the shipped one (`templateThumb`). */
  readonly thumb: (id: string) => Uint8Array | undefined;
}

/**
 * Builds the five made-up models: their adapters and, into `blobs`, every file the fake model host serves.
 * @throws {Error} when the shipped Z-Image-Turbo entry they copy is missing from the template package.
 */
export const diffusionEntries = (blobs: Map<string, Blob>): DiffusionEntries => {
  const base = TEMPLATE_ENTRIES.find((entry) => entry.manifest.id === BASE_ID);
  if (base === undefined) {
    throw new Error(`the template package has no ${BASE_ID} entry to copy`);
  }
  const adapters = SPECS.map((spec) =>
    makeTemplateAdapter({ ...base, manifest: manifestOf(base.manifest, spec, blobs) }),
  );
  const ids = new Set(SPECS.map((spec) => spec.id));
  return {
    adapters,
    thumb: (id) => templateThumb(ids.has(id) ? BASE_ID : id),
  };
};

/** The README of a made-up model's card. */
const readmeOf = (spec: Spec): string =>
  `# ${spec.label}\n\nA made-up model card of the test world, by ${spec.maker}. ${spec.params} parameters.\n\n` +
  '## Usage\n\nIt exists to be looked at: the card shows a README and pictures the way a real one does.\n';

/** The card of the one real adapter model, Qwen-Image 2.1 (its manifest names this repo as its `catalog.card`). */
const QWEN_CARD = 'Qwen/Qwen-Image-2.1';

/** A card repo of the fake Hugging Face: a README and `count` sample pictures (`text-to-image`, the licence shown as `other`). */
export const cardRepo = async (
  id: string,
  title: string,
  count: number,
  seed: number,
): Promise<FakeRepo> => {
  const files: Record<string, Buffer> = {};
  const widget: { text: string; output: string }[] = [];
  for (let n = 0; n < count; n += 1) {
    const path = `samples/${String(n + 1)}.png`;
    files[path] = await makeSampleImage({
      format: 'png',
      width: n === 1 ? 640 : 512,
      height: n === 1 ? 512 : 640,
      seed: seed + n,
    });
    widget.push({ text: `${title}, sample ${String(n + 1)}`, output: path });
  }
  return {
    id,
    pipelineTag: 'text-to-image',
    license: 'other',
    readme: `# ${title}\n\nThe test world's stand-in for the real card of ${title}.\n\n## Usage\n\nIt exists to be looked at: the card shows a README and pictures the way a real one does.\n`,
    widget,
    files,
  };
};

/**
 * The card repos of the fake Hugging Face: a README and 2 to 3 sample pictures each (the model without a `card` has none),
 * and Qwen-Image 2.1's own card, which the real manifest names, so its «Дифузія» card is not offline in a world.
 */
export const diffusionCardRepos = async (): Promise<FakeRepo[]> => {
  const repos: FakeRepo[] = [await cardRepo(QWEN_CARD, 'Qwen-Image 2.1', 3, 900)];
  for (const spec of SPECS) {
    if (spec.card === undefined) {
      continue;
    }
    const files: Record<string, Buffer> = {};
    const widget: { text: string; output: string }[] = [];
    for (let n = 0; n < 2 + (spec.rank % 2); n += 1) {
      const path = `samples/${String(n + 1)}.png`;
      files[path] = await makeSampleImage({
        format: 'png',
        width: n === 1 ? 640 : 512,
        height: n === 1 ? 512 : 640,
        seed: spec.rank * 10 + n,
      });
      widget.push({ text: `${spec.label}, sample ${String(n + 1)}`, output: path });
    }
    repos.push({
      id: spec.card,
      pipelineTag: 'text-to-image',
      license: spec.commercial === 'yes' ? 'apache-2.0' : 'other',
      readme: readmeOf(spec),
      widget,
      files,
    });
  }
  return repos;
};
