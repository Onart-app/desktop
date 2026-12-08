/**
 * The `hub-diffusion` scene: the Hugging Face door of «Моделі зображень» over a fake Hugging Face of image repos. The shipped
 * entries are the families (`LOCAL_SEED`, as in the `local` scene), so a repo's file reads as a family from its made-up header: a whole SDXL-like
 * finetune and an 18+ one, a bare FLUX-like finetune with two files, a whole one of no family (the generic graph), a bare one of none (a family to
 * choose), a gated repo, and, for a search, what cannot run: a text encoder, a quant layout the engine cannot read, a GGUF and a Diffusers pipeline. A LoRA is listed
 * by the fake too, and left out by the studio. Sizes are listed, not real: a repo's files are small. Two repos are served whole and install by one press:
 * the Pocket SDXL finetune and the bare FLUX one, whose parts (`hub-diffusion-seed.ts`) are small files too; the others' listed sizes are not their bytes, so their download fails.
 */
import { makeSampleImage } from '@onart/infra/testing';
import { ggufBytes } from '@onart/core/testing';
import { waitFor } from '@onart/contracts/testing';

import { safetensorsBytes } from '../safetensors.ts';
import { HUB_DIFFUSION_BLOBS } from './hub-diffusion-seed.ts';
import { bare, encoder, torchao, whole } from './local-scene.ts';

import type { FakeRepo } from '../fake-hf.ts';
import type { World } from './world.ts';

const GIB = 1024 ** 3;

/** One model file of a repo: its header, and the size the fake lists for it. */
const weights = (header: unknown, gib: number): { bytes: Buffer; size: number } => ({
  bytes: safetensorsBytes(header, 'weights'.repeat(500)),
  size: Math.round(gib * GIB),
});

/** A repo of image models before its picture is made: `files` are the model files (path → header and listed size), `seed` the sample picture's. */
interface RepoSpec {
  readonly id: string;
  readonly facts: Pick<FakeRepo, 'likes' | 'downloads' | 'license' | 'tags' | 'gated'> & {
    readonly readme: string;
    readonly files: Readonly<Record<string, { bytes: Buffer; size: number }>>;
  };
  readonly seed: number;
}

const imageRepo = (id: string, facts: RepoSpec['facts'], seed: number): RepoSpec => ({
  id,
  facts,
  seed,
});

/** The repo of a spec: its card, a README and one sample picture the card's widget names. */
async function repoOf({ id, facts, seed }: RepoSpec): Promise<FakeRepo> {
  const { files, readme, ...card } = facts;
  const picture = await makeSampleImage({ format: 'png', width: 512, height: 640, seed });
  return {
    id,
    pipelineTag: 'text-to-image',
    ...card,
    readme,
    widget: [{ text: `${id.split('/')[1] ?? id}, a lighthouse at dusk`, output: 'sample.png' }],
    sizes: Object.fromEntries(Object.entries(files).map(([path, file]) => [path, file.size])),
    files: {
      ...Object.fromEntries(Object.entries(files).map(([path, file]) => [path, file.bytes])),
      'sample.png': Buffer.from(picture),
    },
  };
}

const TAG = 'text-to-image';
const SDXL = 'base_model:finetune:stabilityai/stable-diffusion-xl-base-1.0';
const FLUX = 'base_model:finetune:black-forest-labs/FLUX.1-dev';

/** The GGUF of the bare family's tensors (no weight): the dimensions are ggml's, the reverse of the header's. */
const GGUF = Buffer.from(
  ggufBytes([['general.architecture', { str: 'flux' }]], {
    tensors: Object.keys(bare(2)).map((name) => ({ name, dims: [2, 2] })),
  }),
);

/** The repo of the scene whose file the downloader serves whole, and the file's path in it. */
export const POCKET_REPO = 'pocketlab/Pocket-Finetune-XL';
export const POCKET_FILE = 'pocket-finetune-xl.safetensors';

/** One model file of a repo whose listed size is its real one: the downloader can fetch it whole. */
const served = (header: unknown, fill = 'weights'): { bytes: Buffer; size: number } => {
  const bytes = safetensorsBytes(header, fill.repeat(500));
  return { bytes, size: bytes.length };
};

/** The repos of the scene, most downloaded first. */
const SPECS: readonly RepoSpec[] = [
  imageRepo(
    POCKET_REPO,
    {
      likes: 5300,
      downloads: 1_900_000,
      license: 'creativeml-openrail-m',
      tags: [TAG, SDXL],
      readme: '# Pocket Finetune XL\n\nAn SDXL finetune small enough to install in the scene.\n',
      files: { [POCKET_FILE]: served(whole(2)) },
    },
    3,
  ),
  imageRepo(
    'dreamlab/Dream-Finetune-XL',
    {
      likes: 4210,
      downloads: 1_240_000,
      license: 'creativeml-openrail-m',
      tags: [TAG, SDXL],
      readme: '# Dream Finetune XL\n\nA photographic SDXL finetune with soft light.\n',
      files: { 'dream-finetune-xl-fp16.safetensors': weights(whole(2), 6.94) },
    },
    11,
  ),
  imageRepo(
    'fluxsmith/Flux-Finetune-Pro',
    {
      likes: 1380,
      downloads: 410_000,
      license: 'other',
      tags: [TAG, FLUX],
      readme: '# Flux Finetune Pro\n\nA FLUX.1 dev finetune. Two files: fp8 and bf16.\n',
      // served whole, like the Pocket finetune's: the press installs it with the family's parts (the VAE and the two text encoders)
      files: {
        'flux-finetune-pro-fp8.safetensors': served(bare(2), 'fp8 weights'),
        'flux-finetune-pro-bf16.safetensors': served(bare(2), 'bf16 weights'),
      },
    },
    42,
  ),
  imageRepo(
    'nightcafe/Neon-Nights-XL',
    {
      likes: 960,
      downloads: 301_000,
      license: 'creativeml-openrail-m',
      tags: [TAG, SDXL, 'nsfw'],
      readme: '# Neon Nights XL\n\nNeon streets; marked 18+ by the community.\n',
      files: { 'neon-nights-xl.safetensors': weights(whole(2), 6.94) },
    },
    77,
  ),
  imageRepo(
    'oldschool/Realistic-Vision-15',
    {
      likes: 2210,
      downloads: 215_000,
      license: 'creativeml-openrail-m',
      tags: [TAG],
      readme:
        '# Realistic Vision 1.5\n\nAn SD 1.5 finetune: no family in the index, the generic graph runs it.\n',
      files: { 'realistic-vision-15.safetensors': weights(whole(3), 2.13) },
    },
    5,
  ),
  imageRepo(
    'mysteryworks/Unknown-Arch',
    {
      likes: 12,
      downloads: 4100,
      license: 'mit',
      tags: [TAG],
      readme: '# Unknown Arch\n\nA diffusion file of a family the studio has no entry for.\n',
      files: { 'unknown-arch.safetensors': weights(bare(3), 4.2) },
    },
    99,
  ),
  imageRepo(
    'gated-labs/Flux-Gated',
    {
      likes: 3100,
      downloads: 150_000,
      license: 'other',
      gated: true,
      tags: [TAG, FLUX],
      readme: '# Flux Gated\n\nAccess is granted on request.\n',
      files: { 'flux-gated.safetensors': weights(bare(2), 23.8) },
    },
    123,
  ),
  imageRepo(
    'textenc/T5-XXL-Encoder',
    {
      likes: 90,
      downloads: 88_000,
      license: 'apache-2.0',
      tags: [TAG],
      readme: '# T5 XXL encoder\n\nThe text encoder of FLUX, alone.\n',
      files: { 't5xxl-fp16.safetensors': weights(encoder(), 9.79) },
    },
    7,
  ),
  imageRepo(
    'torchlab/Flux-TorchAO',
    {
      likes: 40,
      downloads: 31_000,
      license: 'other',
      tags: [TAG, FLUX],
      readme: '# Flux TorchAO\n\nA FLUX file in a torchao layout.\n',
      files: { 'flux-torchao.safetensors': weights(torchao(), 11.9) },
    },
    8,
  ),
  imageRepo(
    'quantfactory/Flux-Finetune-GGUF',
    {
      likes: 210,
      downloads: 25_000,
      license: 'other',
      tags: [TAG, FLUX],
      readme: '# Flux Finetune GGUF\n\nQ4_0 of a FLUX finetune.\n',
      files: { 'flux-finetune-Q4_0.gguf': { bytes: GGUF, size: Math.round(6.8 * GIB) } },
    },
    9,
  ),
  imageRepo(
    'pipelines/SDXL-Diffusers-Only',
    {
      likes: 66,
      downloads: 12_000,
      license: 'openrail++',
      tags: [TAG, SDXL],
      readme: '# SDXL Diffusers\n\nA Diffusers pipeline: folders of components, no single file.\n',
      files: {
        'model_index.json': { bytes: Buffer.from('{}'), size: 2 },
        'unet/diffusion_pytorch_model.safetensors': weights(whole(2), 5.14),
        'vae/diffusion_pytorch_model.safetensors': weights(encoder(), 0.33),
      },
    },
    10,
  ),
  imageRepo(
    'lorafolks/Ink-Wash-LoRA',
    {
      likes: 800,
      downloads: 900_000,
      license: 'mit',
      tags: [TAG, 'lora', SDXL],
      readme: '# Ink Wash LoRA\n\nA LoRA: the studio lists it in «LoRA».\n',
      files: { 'ink-wash.safetensors': weights(whole(2), 0.2) },
    },
    12,
  ),
];

/**
 * The scene: a 24 GB GPU and 64 GB of RAM, the repos added to the fake Hugging Face, and the catalog waited for until it lists them (the list
 * arrives after the first read, announced by `models.catalog-changed`).
 */
export const hubDiffusionScene = async (world: World): Promise<void> => {
  world.switches.gpuTotalMb = 24_576;
  world.switches.ramTotalMb = 65_536;
  const repos = await Promise.all(SPECS.map(repoOf));
  world.hf.add(repos);
  // the downloader serves their files whole: the one repo whose listed size is its real one installs
  for (const repo of repos) {
    world.repoFiles.set(repo.id, { ...repo.files });
  }
  // the files of the FLUX.1 dev family (the parts of the Flux finetune), pinned small in the scene's seed, are served by the model host
  for (const blob of HUB_DIFFUSION_BLOBS) {
    world.blobs.set(blob.name, blob);
  }
  await waitFor(
    async () => {
      const { items } = await world.client.models.catalog({ filters: { memory: 'all' } });
      return items.some((item) => item.source === 'hub');
    },
    'the Hugging Face repos to be listed',
    { stepMs: 200 },
  );
};
