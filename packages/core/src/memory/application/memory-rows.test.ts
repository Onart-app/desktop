import { describe, expect, it } from 'vitest';

import { actCause } from '../domain/causes.ts';
import { chosenDiffusion, settle } from '../testing/index.ts';
import { makeServiceWorld } from '../testing/service-world.ts';

import type { ChosenPart } from './memory-service.ts';
import type { MemoryPartKey, ModelMemory } from '@onart/contracts';

// One memory row per file, whatever reports it: a helper's companion file counts in its helper's row, and a chosen part's file
// held under another key counts in the chosen part's row.

const IMAGE = 'diffusion:aaaaaaaaaaaaaaaa';
const ENCODER = 'text-encoder:bbbbbbbbbbbbbbbb';
const IMAGE_VAE = 'vae:cccccccccccccccc';
const SEEDVR2 = 'diffusion:dddddddddddddddd';
const SEEDVR2_OWN_VAE = 'vae:eeeeeeeeeeeeeeee';
const ENCODER_ON_CPU = 'text-encoder:ffffffffffffffff';

const AT = '2026-10-24T10:00:00.000Z';

/** SeedVR2 3B's two files and their sizes in MiB: its diffusion model and the VAE its row needs beside it. */
const SEEDVR2_3B = 'seedvr2_3b.safetensors';
const SEEDVR2_VAE = 'seedvr2_vae.safetensors';
const SEEDVR2_MB = { model: 300, vae: 50 } as const;

/** A part of the image model, of `role`, read from `file`. */
const modelPart = (key: MemoryPartKey, role: 'text-encoder' | 'vae', file: string): ChosenPart => ({
  spec: { key, role, class: role === 'vae' ? 'VAELoader' : 'CLIPLoader', file },
  name: file,
  models: ['qwen-image-2-1'],
  device: 'gpu',
  sizeMb: 1000,
  sizeFrom: 'file',
  auto: false,
});

/** A part of the upscaler as a procedure names it: no model, the procedures' switch. */
const helperPart = ({
  key,
  role,
  file,
  sizeMb,
  partOf,
}: {
  key: MemoryPartKey;
  role: 'diffusion' | 'vae';
  file: string;
  sizeMb: number;
  partOf?: MemoryPartKey;
}): ChosenPart => ({
  spec: { key, role, class: role === 'vae' ? 'VAELoader' : 'UNETLoader', file },
  name: partOf === undefined ? 'SeedVR2 3B' : file,
  models: [],
  device: 'gpu',
  sizeMb,
  sizeFrom: 'file',
  auto: false,
  loadType: 'aux',
  ...(partOf === undefined ? {} : { partOf }),
});

/** The image model and SeedVR2 3B with its VAE, as the panel chooses them. */
const imageAndUpscaler = (): ChosenPart[] => [
  chosenDiffusion(IMAGE, 6000),
  modelPart(ENCODER, 'text-encoder', 'qwen_encoder.safetensors'),
  modelPart(IMAGE_VAE, 'vae', 'qwen_vae.safetensors'),
  helperPart({ key: SEEDVR2, role: 'diffusion', file: SEEDVR2_3B, sizeMb: SEEDVR2_MB.model }),
  helperPart({
    key: SEEDVR2_OWN_VAE,
    role: 'vae',
    file: SEEDVR2_VAE,
    sizeMb: SEEDVR2_MB.vae,
    partOf: SEEDVR2,
  }),
];

/** The parts of a status by key. */
const byKey = (memory: ModelMemory) => new Map(memory.parts.map((part) => [part.key, part]));

describe('a helper’s companion file counts in its helper’s row', () => {
  it('lists one VAE, the image model’s, and SeedVR2 3B whose size counts its VAE; the image model’s parts stay its own', async () => {
    const world = makeServiceWorld({});
    world.service.choose(imageAndUpscaler());

    const memory = await world.service.status();
    const parts = byKey(memory);

    expect(memory.parts.filter((part) => part.role === 'vae').map((part) => part.key)).toEqual([
      IMAGE_VAE,
    ]);
    expect(parts.get(SEEDVR2)?.sizeMb).toBe(SEEDVR2_MB.model + SEEDVR2_MB.vae);
    expect(parts.get(IMAGE_VAE)?.sizeMb).toBe(1000);
    expect(parts.get(ENCODER)?.models).toEqual(['qwen-image-2-1']);
  });

  it('loads and unloads SeedVR2 with its VAE from its row', async () => {
    const world = makeServiceWorld({});
    world.service.choose(imageAndUpscaler());

    await world.service.load({ keys: [SEEDVR2], to: 'vram', cause: actCause('user', AT) });
    await settle();
    expect([...world.engine.held.keys()].sort()).toEqual([SEEDVR2, SEEDVR2_OWN_VAE]);
    expect(byKey(await world.service.status({ fresh: true })).get(SEEDVR2)?.state).toBe('loaded');

    await world.service.unload({ keys: [SEEDVR2], to: 'none', cause: actCause('user', AT) });
    await settle();
    expect([...world.engine.held.keys()]).toEqual([]);
  });
});

describe('a chosen part’s file held under another key counts in the chosen part’s row', () => {
  it('lists the encoder once with both holds’ memory, never loads the other key again, and unloads both', async () => {
    const world = makeServiceWorld({});
    const onGpu = modelPart(ENCODER, 'text-encoder', 'qwen_encoder.safetensors');
    world.service.choose([chosenDiffusion(IMAGE, 6000), onGpu]);
    await world.service.load({ keys: [ENCODER], to: 'vram', cause: actCause('user', AT) });
    await settle();
    // the encoder's switch to the processor: the chosen part has another key, the old one is still held
    world.service.choose([
      chosenDiffusion(IMAGE, 6000),
      { ...onGpu, spec: { ...onGpu.spec, key: ENCODER_ON_CPU }, device: 'cpu' },
    ]);

    const before = await world.service.status({ fresh: true });
    const encoders = before.parts.filter((part) => part.role === 'text-encoder');
    expect(encoders.map((part) => part.key)).toEqual([ENCODER_ON_CPU]);
    expect(encoders[0]?.vramMb).toBe(1024);

    await world.service.load({ keys: [ENCODER_ON_CPU], to: 'ram', cause: actCause('user', AT) });
    await settle();
    expect(world.engine.calls.holds.filter((key) => key === ENCODER)).toHaveLength(1);

    await world.service.unload({
      keys: [ENCODER_ON_CPU],
      to: 'none',
      cause: actCause('user', AT),
    });
    await settle();
    expect([...world.engine.held.keys()]).toEqual([]);
  });
});
