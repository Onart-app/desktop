/**
 * The models of the world's fake Civitai: the «LoRA» catalog's Civitai rows for the stub model's family, with pictures and
 * trigger words, so the cards and pages can be shot with and without a key. The Civitai base name is one the stub's family is given here
 * ({@link withWorldCivitaiBases}); the real families' names are the contracts' table. Weights are real safetensors headers with filler data;
 * pictures are flat colours.
 */
import { makeSampleImage } from '@onart/infra/testing';

import { stubHeader } from '../lora-headers.ts';
import { safetensorsBytes } from '../safetensors.ts';

import type { Manifest } from '@onart/contracts';
import type { FakeCivitaiModel } from '../fake-civitai.ts';

/** The key the world's fake Civitai accepts for a download: stored in «Ключі джерел», it unlocks the Civitai rows. */
export const WORLD_CIVITAI_KEY = 'civ_world_key_0123456789';

/** The Civitai base name the world gives the stub model's family. */
const WORLD_CIVITAI_BASE = 'SDXL 1.0';

const kb = (count: number): string => 'x'.repeat(count * 1024);
const weights = (kilobytes: number, tag: string) =>
  safetensorsBytes(stubHeader(), `${tag}${kb(kilobytes)}`);
const picture = (seed: number, size: [number, number]) =>
  makeSampleImage({
    format: seed % 2 === 0 ? 'jpeg' : 'png',
    width: size[0],
    height: size[1],
    seed,
  });

/** The stub's manifest with the world's Civitai base name for its LoRA hub (the family has Civitai LoRAs; Qwen-Image 2.1's has none). */
export const withWorldCivitaiBases = (manifest: Manifest): Manifest => {
  const { loras } = manifest;
  if (loras?.hub === undefined) {
    return manifest;
  }
  return {
    ...manifest,
    loras: { ...loras, hub: { ...loras.hub, civitaiBases: [WORLD_CIVITAI_BASE] } },
  };
};

/** The fake Civitai's models: a few with pictures and trigger words, one with a long name, one with no picture. */
export const worldCivitaiModels = async (): Promise<FakeCivitaiModel[]> => [
  {
    id: 7001,
    name: 'Ink Wash XL',
    base: WORLD_CIVITAI_BASE,
    creator: 'brushwork',
    description: '<p>Soft brush-and-ink look for SDXL. Use it at 0.8 to 1.0.</p>',
    downloads: 48_200,
    likes: 3100,
    trainedWords: ['inkwash style', 'sumi'],
    commercial: ['Image', 'RentCivit'],
    files: [{ name: 'ink_wash_xl.safetensors', bytes: weights(220, 'ink') }],
    pictures: [
      { bytes: await picture(11, [512, 640]), prompt: 'a heron over a river, inkwash style' },
      { bytes: await picture(12, [640, 512]), prompt: 'mountains in mist, sumi' },
    ],
  },
  {
    id: 7002,
    name: 'Neon Alley Photo Style',
    base: WORLD_CIVITAI_BASE,
    creator: 'nightshift',
    description: '<p>Rain, neon and wet asphalt.</p>',
    downloads: 31_050,
    likes: 1800,
    trainedWords: ['neonalley'],
    commercial: ['Image', 'Rent', 'Sell'],
    files: [{ name: 'neon_alley.safetensors', bytes: weights(300, 'neon') }],
    pictures: [{ bytes: await picture(13, [432, 768]) }],
  },
  {
    id: 7003,
    name: 'Claymation Characters v2 — a long name that has to be cut by the card and shown whole on the page',
    base: WORLD_CIVITAI_BASE,
    creator: 'clayworks',
    downloads: 9400,
    likes: 520,
    trainedWords: ['clay figure', 'stop motion', 'fingerprints'],
    files: [{ name: 'clay_v2.safetensors', bytes: weights(150, 'clay') }],
    pictures: [{ bytes: await picture(14, [512, 512]) }, { bytes: await picture(15, [768, 432]) }],
  },
  {
    id: 7004,
    name: 'Flat Icons',
    base: WORLD_CIVITAI_BASE,
    creator: 'flatkit',
    downloads: 1200,
    likes: 80,
    files: [{ name: 'flat_icons.safetensors', bytes: weights(90, 'flat') }],
  },
];
