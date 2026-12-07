/**
 * The fake OpenModelDB of the world (`helpers/openmodeldb`): until the preset turns it on, the helper catalog lists its seed offline, as it
 * always did; once on, `openmodeldb.info`'s list answers with a few upscalers (a pair, two pairs, a single picture, none) whose files sit
 * on GitHub, and the example pictures answer from the picture hosts the studio fetches them from. Nothing reaches the network.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { makeSampleImage } from '@onart/infra/testing';

import type { Preset } from './presets.ts';

/** The fake host's switch and its `fetch`, handed to the helper catalog's web options. */
export interface WorldHelperWeb {
  /** Whether the list and the pictures answer; off, every call fails as an offline PC's would. */
  on: boolean;
  readonly fetch: typeof fetch;
}

const LIST_URL = 'https://openmodeldb.info/api/v1/models.json';
/** The size of the fake ×1 cleaner's file: small, so `helpers/restorers` can lay a file of exactly that size. */
const RESTORER_BYTES = 2048;
/** The made-up hash of a model's file: one per model, since two rows with one hash are one file. */
const shaOf = (name: string): string => Buffer.from(name.padEnd(32, '.')).toString('hex');

/** A model of the fake list: its example pictures are `imgsli.com` addresses named by `pairs` and `singles`. */
const model = (
  name: string,
  images: readonly unknown[],
  extra: Record<string, unknown> = {},
): Record<string, unknown> => ({
  name,
  author: 'fake-author',
  license: 'CC-BY-4.0',
  architecture: 'esrgan',
  scale: 4,
  tags: ['photo', 'denoise'],
  description: `${name} is a made-up upscaler of the world's fake list.`,
  date: '2025-06-01',
  images,
  resources: [
    {
      platform: 'pytorch',
      type: 'pth',
      size: 67_000_000,
      sha256: shaOf(name),
      urls: [`https://github.com/fake/${name}/releases/download/v1/${name}.pth`],
    },
  ],
  ...extra,
});

const pair = (id: string, caption?: string) => ({
  type: 'paired',
  LR: `https://imgsli.com/i/${id}-lr.png`,
  SR: `https://imgsli.com/i/${id}-sr.png`,
  ...(caption === undefined ? {} : { caption }),
});

/** The fake list: a model with three pairs, one with a pair, one with a single picture, one with none. */
const LIST = {
  '4x-Fox': model('4x_Fox', [pair('a', 'A fox in the snow'), pair('b'), pair('c', 'Fine grain')]),
  '4x-Harbour': model('4x_Harbour', [pair('d', 'A harbour at night')], {
    resources: [
      {
        platform: 'pytorch',
        type: 'pth',
        size: 33_000_000,
        sha256: shaOf('harbour'),
        urls: ['https://huggingface.co/fake/harbour/resolve/main/4x_Harbour.pth'],
      },
    ],
  }),
  '2x-Single': model('2x_Single', [
    { type: 'standalone', url: 'https://imgsli.com/i/e-sr.png', caption: 'One example' },
  ]),
  '4x-Plain': model('4x_Plain', []),
  '1x-DeJPG': model('1x_DeJPG', [pair('f', 'JPEG blocks')], {
    scale: 1,
    tags: ['jpeg', 'compression-removal', 'restoration'],
    resources: [
      {
        platform: 'pytorch',
        type: 'pth',
        size: RESTORER_BYTES,
        sha256: shaOf('dejpg'),
        urls: ['https://github.com/fake/1x_DeJPG/releases/download/v1/1x_DeJPG.pth'],
      },
    ],
  }),
  '1x-Denoise': model('1x_Denoise', [], { scale: 1, tags: ['denoise', 'restoration'] }),
};

/** The fake host: sample pictures the studio fetches and resizes like any card picture. */
export async function makeWorldHelperWeb(): Promise<WorldHelperWeb> {
  const before = await makeSampleImage({ format: 'png', width: 640, height: 420, seed: 31 });
  const after = await makeSampleImage({ format: 'png', width: 640, height: 420, seed: 200 });
  const web: WorldHelperWeb = {
    on: false,
    fetch: (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (!web.on) {
        return Promise.reject(new TypeError('fetch failed'));
      }
      if (url === LIST_URL) {
        return Promise.resolve(Response.json(LIST));
      }
      if (url.startsWith('https://imgsli.com/i/')) {
        const bytes = url.endsWith('-lr.png') ? before : after;
        return Promise.resolve(new Response(bytes, { headers: { 'content-type': 'image/png' } }));
      }
      return Promise.reject(new TypeError('fetch failed'));
    },
  };
  return web;
}

/** `helpers/openmodeldb`: the fake OpenModelDB answers (its list reads after the helper catalog's retry, 1.5 s) and `helpers/offline` puts it back. */
export const HELPER_PRESETS: Readonly<Record<string, Preset>> = {
  'helpers/openmodeldb': {
    about:
      'scene `models`: OpenModelDB answers with four upscalers whose files sit on GitHub or Hugging Face (three with before-and-after pairs, one with a single picture, one with none), so the helper catalog lists their rows, providers and pictures after its retry (1.5 s); `helpers/offline` undoes it',
    run: (world) => {
      world.helperWeb.on = true;
      return Promise.resolve({ openmodeldb: 'on' });
    },
  },
  'helpers/own-file': {
    about:
      'scene `models`: an upscaler of the owner’s own, `my_own_upscaler.pth`, lies in the models folder that no list names, so the helper catalog shows a row of provider `local` (reload the page to see it)',
    run: (world) => {
      const folder = join(world.modelsHome, 'upscale_models');
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, 'my_own_upscaler.pth'), Buffer.alloc(2048, 1));
      return Promise.resolve({ placed: 'upscale_models/my_own_upscaler.pth' });
    },
  },
  'helpers/restorers': {
    about:
      'scene `models`: OpenModelDB answers (as `helpers/openmodeldb`) with two ×1 cleaners among its models, and `1x_DeJPG.pth` lies in the models folder, so «Очищення» has one installed restorer and the catalog lists both under it (reload the page to see it)',
    run: (world) => {
      world.helperWeb.on = true;
      const folder = join(world.modelsHome, 'upscale_models');
      mkdirSync(folder, { recursive: true });
      writeFileSync(join(folder, '1x_DeJPG.pth'), Buffer.alloc(RESTORER_BYTES, 1));
      return Promise.resolve({ placed: 'upscale_models/1x_DeJPG.pth' });
    },
  },
  'helpers/decoders': {
    about:
      'scene `models`: three preview decoders lie in the models folder (`taesdxl_decoder.pth` and `.safetensors`, one engine name, and `taef1_decoder.pth`), so the «Декодер превʼю» cell lists them with the installed models each fits and the decoder catalog says «Для: …» (reload the page to see it)',
    run: (world) => {
      const folder = join(world.modelsHome, 'vae_approx');
      mkdirSync(folder, { recursive: true });
      for (const file of [
        'taesdxl_decoder.pth',
        'taesdxl_decoder.safetensors',
        'taef1_decoder.pth',
      ]) {
        writeFileSync(join(folder, file), Buffer.alloc(2048, 1));
      }
      return Promise.resolve({ placed: 'vae_approx' });
    },
  },
  'helpers/several-files-partial': {
    about:
      'scene `models`: the model of SeedVR2 3B lies in the models folder (`diffusion_models`) and its VAE does not, so its catalog row reads missing with the VAE named (reload the page to see it); `helpers/several-files` lays the VAE too',
    run: (world) => {
      world.setModelFile('seedvr2_3b_int8_convrot.safetensors', true);
      world.setModelFile('seedvr2_ema_vae_fp16.safetensors', false);
      return Promise.resolve({ placed: 'diffusion_models/seedvr2_3b_int8_convrot.safetensors' });
    },
  },
  'helpers/several-files': {
    about:
      'scene `models`: SeedVR2 3B is installed, its model in `diffusion_models` and its VAE in `vae`, so its row reads installed and «Збільшення» lists it (reload the page to see it)',
    run: (world) => {
      world.setModelFile('seedvr2_3b_int8_convrot.safetensors', true);
      world.setModelFile('seedvr2_ema_vae_fp16.safetensors', true);
      return Promise.resolve({ placed: ['diffusion_models', 'vae'] });
    },
  },
  'helpers/offline': {
    about: 'scene `models`: OpenModelDB is out of reach again, as it is in the world by default',
    run: (world) => {
      world.helperWeb.on = false;
      return Promise.resolve({ openmodeldb: 'off' });
    },
  },
};
