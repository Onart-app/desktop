import { NOBG_ARCHITECTURE, PREVIEW_DECODER } from '@onart/contracts';

import { POSTPROCESS_MODELS } from '../comfy/postprocess-models.ts';

import type { PostProcessModel } from '../comfy/postprocess-models.ts';
import type { HelperEntry } from '@onart/core';

// The rows a clean PC lists with no network: the models the studio runs today (`POSTPROCESS_MODELS`, which stays the one owner of their
// pinned sources) with what the lists would say of them, and the other checkpoints of the cut-out release, whose hash is the one we read.

/** InSPyReNet rests in RAM and computes on the GPU with 3 GB (`CUTOUT_VRAM` in the engine's node): the gate's room for a job on it. */
const INSPYRENET_ACTIVATION_MB = 3072;

/**
 * FeyNobg's one weight file at the commit it was read at, the working room a job on it asks beyond the weights (torch's peak of 3 219 MB
 * less the 1 003 MB of weights, rounded up), and the repo it lies in: `placeOf`'s folder for a repo file, so the generic name never clashes.
 */
const FEYNOBG = {
  repo: 'feyninc/FeyNobg',
  commit: 'c1fd67fbefe3efeb78fe2a003270fb5350a0bb1c',
  bytes: 1_051_353_168,
  sha256: '7ee181389acf07c6dcf3d72caba2d169224caacdde8bb837ecf7aa3e22e0c3aa',
  activationMb: 2560,
} as const;

/**
 * SeedVR2 as the engine reads it (Comfy-Org's split files) at the commit read: the diffusion model of each size and the VAE both share,
 * each pinned by size and sha256. The working room beyond the weights is torch's peak (4.5 GB) less the 4 GB of the 3B's weights.
 */
const SEEDVR2 = {
  repo: 'Comfy-Org/SeedVR2',
  commit: 'a31b4bb015e3c4c5e0f518cfbe071c808e3929ce',
  date: '2026-07-15',
  activationMb: 1024,
  vae: {
    path: 'vae/seedvr2_ema_vae_fp16.safetensors',
    bytes: 501_324_814,
    sha256: '20678548f420d98d26f11442d3528f8b8c94e57ee046ef93dbb7633da8612ca1',
  },
  models: [
    {
      name: 'SeedVR2 3B',
      path: 'diffusion_models/seedvr2_3b_int8_convrot.safetensors',
      bytes: 3_458_259_704,
      sha256: 'c3dec8bcc5916843a8a858572970597462e1f2dc598d6dfd818f6cd40f53a157',
      advised: true,
    },
    {
      name: 'SeedVR2 7B',
      path: 'diffusion_models/seedvr2_7b_int8_convrot.safetensors',
      bytes: 8_334_897_976,
      sha256: '5aa0d25fc9d35e449b659d0c9a5dcb22e2a4fa04032101b95a39da42b32c1be6',
      advised: false,
    },
  ],
} as const;

/** The pinned address of a file of the SeedVR2 repo at the commit read. */
const seedvr2Fetch = (path: string, bytes: number, sha256: string) => ({
  url: `https://huggingface.co/${SEEDVR2.repo}/resolve/${SEEDVR2.commit}/${path}`,
  bytes,
  sha256,
});

/** The name of a repo path's file: its last segment, the name it has in its folder. */
const fileOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

/** The SeedVR2 rows: an upscaler of two files (the model and the VAE), run by the engine's own nodes; the 3B is advised, never the default. */
const SEEDVR2_ENTRIES: readonly HelperEntry[] = SEEDVR2.models.map((model): HelperEntry => ({
  kind: 'upscaler',
  file: fileOf(model.path),
  runner: 'seedvr2',
  name: model.name,
  source: 'seed',
  author: 'ByteDance',
  license: 'Apache-2.0',
  architecture: 'seedvr2',
  tags: ['photo', 'general'],
  date: SEEDVR2.date,
  page: `https://huggingface.co/${SEEDVR2.repo}`,
  activationMb: SEEDVR2.activationMb,
  ...(model.advised ? { advised: true as const } : {}),
  bytes: model.bytes,
  sha256: model.sha256,
  fetch: seedvr2Fetch(model.path, model.bytes, model.sha256),
  companions: [
    {
      role: 'vae',
      file: fileOf(SEEDVR2.vae.path),
      bytes: SEEDVR2.vae.bytes,
      sha256: SEEDVR2.vae.sha256,
      fetch: seedvr2Fetch(SEEDVR2.vae.path, SEEDVR2.vae.bytes, SEEDVR2.vae.sha256),
    },
  ],
}));

/** What a seeded model is called and said to be; the file, size, hash and address come from its `POSTPROCESS_MODELS` row. */
const FACTS: Readonly<
  Record<
    PostProcessModel['kind'],
    Omit<HelperEntry, 'kind' | 'file' | 'fetch' | 'bytes' | 'sha256'>
  >
> = {
  'upscale-2048': {
    name: 'Remacri',
    source: 'seed',
    author: 'foolhardy',
    license: 'CC-BY-NC-SA-4.0',
    architecture: 'esrgan',
    scale: 4,
    tags: ['photo', 'general'],
    page: 'https://openmodeldb.info/models/4x-Remacri',
    crown: true,
  },
  cutout: {
    name: 'InSPyReNet base',
    source: 'seed',
    author: 'plemeri',
    tags: ['general'],
    page: 'https://github.com/plemeri/transparent-background',
    activationMb: INSPYRENET_ACTIVATION_MB,
    advised: true,
  },
  [PREVIEW_DECODER]: {
    name: 'taeqi2_1',
    source: 'seed',
    author: 'madebyollin',
    license: 'MIT',
    tags: [],
    page: 'https://github.com/madebyollin/taesd',
  },
};

const KIND_OF: Readonly<Record<PostProcessModel['kind'], HelperEntry['kind']>> = {
  'upscale-2048': 'upscaler',
  cutout: 'cutout',
  [PREVIEW_DECODER]: 'preview-decoder',
};

/** The other checkpoints the cut-out release (`transparent-background` 1.2.12) holds, with the sha256 of each file. */
const CUTOUT_RELEASE = 'https://github.com/plemeri/transparent-background/releases/download/1.2.12';
const CUTOUT_BYTES = 367_520_613;
const CUTOUT_EXTRA = [
  {
    file: 'ckpt_fast.pth',
    name: 'InSPyReNet fast',
    sha256: 'e61ed7e85763dd83a796e1d650ea78604fff524121750858c54a6b560ac58c82',
  },
  {
    file: 'ckpt_base_nightly.pth',
    name: 'InSPyReNet base, nightly',
    sha256: '86b896ce80988f5cae1a401746e621c8389e177e03c667e2ad493c1f84b8dbd4',
  },
] as const;

const seeded = (model: PostProcessModel): HelperEntry => ({
  ...FACTS[model.kind],
  kind: KIND_OF[model.kind],
  file: model.file,
  bytes: model.source.bytes,
  sha256: model.source.sha256,
  fetch: { url: model.source.url, bytes: model.source.bytes, sha256: model.source.sha256 },
});

/**
 * The recommended partners of the models the studio runs, and the cut-out's crown (FeyNobg is the kind's default; InSPyReNet base stays
 * advised and pickable). The others are advised (the crown icon), never a kind's default, so installing one changes nothing that runs. The lists fill what is left once they answer (BiRefNet's file address, hash, date); a hash is not pinned
 * here, so the studio's delete proof stays with its own files and its recorded downloads.
 */
const ADVISED: readonly HelperEntry[] = [
  {
    kind: 'upscaler',
    file: 'RealESRGAN_x4plus.pth',
    name: 'Real-ESRGAN x4plus',
    source: 'seed',
    author: 'xinntao',
    license: 'BSD-3-Clause',
    architecture: 'esrgan',
    scale: 4,
    tags: [],
    page: 'https://openmodeldb.info/models/4x-realesrgan-x4plus',
    advised: true,
    fetch: {
      url: 'https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth',
      bytes: 67_040_989,
      sha256: '4fa0d38905f75ac06eb49a7951b426670021be3018265fd191d2125df9d682f1',
    },
  },
  {
    kind: 'cutout',
    file: 'birefnet.safetensors',
    name: 'BiRefNet',
    source: 'seed',
    author: 'ZhengPeng7',
    license: 'mit',
    tags: [],
    page: 'https://huggingface.co/Comfy-Org/BiRefNet',
    advised: true,
  },
  {
    kind: 'cutout',
    file: `hf/${FEYNOBG.repo}/model.safetensors`,
    name: 'FeyNobg',
    source: 'seed',
    author: 'feyninc',
    license: 'Apache-2.0',
    architecture: NOBG_ARCHITECTURE,
    tags: ['general'],
    date: '2026-07-25',
    page: `https://huggingface.co/${FEYNOBG.repo}`,
    activationMb: FEYNOBG.activationMb,
    crown: true,
    bytes: FEYNOBG.bytes,
    sha256: FEYNOBG.sha256,
    fetch: {
      url: `https://huggingface.co/${FEYNOBG.repo}/resolve/${FEYNOBG.commit}/model.safetensors`,
      bytes: FEYNOBG.bytes,
      sha256: FEYNOBG.sha256,
    },
  },
];

/** The seed: each model the studio runs, its advised partners, SeedVR2 and the cut-out release's other two checkpoints. */
export const HELPER_SEED: readonly HelperEntry[] = [
  ...POSTPROCESS_MODELS.map(seeded),
  ...ADVISED,
  ...SEEDVR2_ENTRIES,
  ...CUTOUT_EXTRA.map((extra): HelperEntry => ({
    kind: 'cutout',
    file: extra.file,
    name: extra.name,
    source: 'seed',
    author: 'plemeri',
    tags: [],
    page: 'https://github.com/plemeri/transparent-background',
    activationMb: INSPYRENET_ACTIVATION_MB,
    bytes: CUTOUT_BYTES,
    sha256: extra.sha256,
    fetch: { url: `${CUTOUT_RELEASE}/${extra.file}`, bytes: CUTOUT_BYTES, sha256: extra.sha256 },
  })),
];
