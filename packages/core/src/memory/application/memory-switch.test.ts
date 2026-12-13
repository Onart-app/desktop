import { describe, expect, it } from 'vitest';

import { actCause } from '../domain/causes.ts';
import { settle } from '../testing/index.ts';
import { makeServiceWorld, SERVICE_WORLD_START } from '../testing/service-world.ts';

import type { ChosenPart } from './memory-service.ts';

// A switch of model: the first job on another model takes the old setup out of memory.

const AT = SERVICE_WORLD_START;
const KREA = 'diffusion:aaaaaaaaaaaaaaaa';
const KREA_ENCODER = 'textEncoder:aaaaaaaaaaaaaaaa';
const SHARED_VAE = 'vae:aaaaaaaaaaaaaaaa';
const IDEOGRAM = 'diffusion:bbbbbbbbbbbbbbbb';
const IDEOGRAM_ENCODER = 'textEncoder:bbbbbbbbbbbbbbbb';
const SMALL_UPSCALER = 'upscaler:aaaaaaaaaaaaaaaa';
const BIG_UPSCALER = 'upscaler:bbbbbbbbbbbbbbbb';

/** One part as a chosen set names it: `models` empty is a procedure's helper. */
const part = (key: string, models: readonly string[]): ChosenPart => ({
  spec: { key, role: key.split(':')[0] ?? '', class: 'Loader' },
  name: key,
  models: [...models],
  device: 'gpu',
  sizeMb: 2000,
  sizeFrom: 'file',
  auto: true,
});

const KREA_SETUP = [part(KREA, ['krea']), part(KREA_ENCODER, ['krea']), part(SHARED_VAE, ['krea'])];
const IDEOGRAM_SETUP = [
  part(IDEOGRAM, ['ideogram']),
  part(IDEOGRAM_ENCODER, ['ideogram']),
  part(SHARED_VAE, ['ideogram']),
];

/** A world where the setup `parts` is chosen and held, every «Автоматично» switch on. */
const heldWorld = async (parts: readonly ChosenPart[], auto = true) => {
  const world = makeServiceWorld({});
  world.config.setAutoLoad({ diffusion: auto, aux: auto });
  world.service.setEngine({ state: 'ready' });
  world.service.choose(parts);
  await world.service.load({ keys: parts.map((one) => one.spec.key), cause: actCause('auto', AT) });
  await settle();
  return world;
};

const switchTo = async (
  world: Awaited<ReturnType<typeof heldWorld>>,
  keys: readonly string[],
): Promise<string[]> => {
  const released = world.service.releaseOldSetup({ keys, by: 'ideogram' });
  await settle();
  return released;
};

describe('a job on another model releases the old setup', () => {
  it('takes out the old model, its encoder and what only it names, and keeps a part the new model shares', async () => {
    const world = await heldWorld(KREA_SETUP);
    world.service.choose(IDEOGRAM_SETUP); // choosing releases nothing
    expect(world.engine.calls.releases).toEqual([]);

    const released = await switchTo(world, [IDEOGRAM, IDEOGRAM_ENCODER, SHARED_VAE]);

    expect(released.sort()).toEqual([KREA, KREA_ENCODER].sort());
    expect([...world.engine.held.keys()]).toEqual([SHARED_VAE]);
    expect(world.service.recent(KREA).at(-1)?.cause).toMatchObject({
      kind: 'switch',
      by: 'ideogram',
    });
    expect(world.stops()).toBe(0); // the engine is never stopped for a switch, though it held nothing of the old setup after it
  });

  it('never stops the engine between the release and the job’s own load, though nothing of ours is left held', async () => {
    const world = await heldWorld([part(KREA, ['krea'])]);
    world.service.choose([part(IDEOGRAM, ['ideogram'])]);

    expect(await switchTo(world, [IDEOGRAM])).toEqual([KREA]);
    expect(world.engine.held.size).toBe(0);
    expect(world.stops()).toBe(0);
  });

  it('keeps the parts a queued or waiting job on the old model needs', async () => {
    const world = await heldWorld(KREA_SETUP);
    world.service.choose(IDEOGRAM_SETUP);
    world.demand.setNeeded([KREA, KREA_ENCODER, SHARED_VAE]); // the queue's, on either side of the anonymous session

    expect(await switchTo(world, [IDEOGRAM, IDEOGRAM_ENCODER, SHARED_VAE])).toEqual([]);
    expect(world.engine.calls.releases).toEqual([]);
  });

  it('a part at a fixed place leaves too: the place is no reason to stay', async () => {
    const world = makeServiceWorld({});
    world.config.setAutoLoad({ diffusion: true, aux: true });
    world.config.setPlace(KREA, 'ram');
    world.service.choose(KREA_SETUP);
    await world.service.load({ keys: [KREA], cause: actCause('auto', AT) });
    await settle();
    world.service.choose(IDEOGRAM_SETUP);

    expect(await switchTo(world, [IDEOGRAM, IDEOGRAM_ENCODER, SHARED_VAE])).toEqual([KREA]);
  });

  it('with «Автоматично» off nothing leaves: loading and unloading are both his hand', async () => {
    const world = await heldWorld(KREA_SETUP, false);
    world.service.choose(IDEOGRAM_SETUP);

    expect(await switchTo(world, [IDEOGRAM, IDEOGRAM_ENCODER, SHARED_VAE])).toEqual([]);
    expect(world.engine.calls.releases).toEqual([]);
  });

  it('an explicit load of the new model releases nothing', async () => {
    const world = await heldWorld(KREA_SETUP);
    world.service.choose(IDEOGRAM_SETUP);
    await world.service.load({ keys: [IDEOGRAM], cause: actCause('user', AT) });
    await settle();

    expect(world.engine.calls.releases).toEqual([]);
    expect(world.engine.held.has(KREA)).toBe(true);
  });
});

describe('a procedure job', () => {
  it('releases only the former pick of its helper and never the diffusion setup', async () => {
    const world = await heldWorld([
      ...KREA_SETUP,
      part(SMALL_UPSCALER, []),
      part(BIG_UPSCALER, []),
    ]);
    world.service.choose([...KREA_SETUP, part(BIG_UPSCALER, [])]);

    const released = await switchTo(world, [BIG_UPSCALER]);

    expect(released).toEqual([SMALL_UPSCALER]);
    expect(world.engine.held.has(KREA)).toBe(true);
  });

  it('keeps a part built on a diffusion loader under the procedure’s switch (aux): auto after a settings change, released by a switch, with the image models’ switch off', async () => {
    const OLD_DIT = 'diffusion:cccccccccccccccc';
    const NEW_DIT = 'diffusion:dddddddddddddddd';
    const own = (key: string): ChosenPart => ({ ...part(key, []), loadType: 'aux' });
    const world = makeServiceWorld({});
    world.config.setAutoLoad({ diffusion: false, aux: true });
    world.service.setEngine({ state: 'ready' });
    world.service.choose([own(OLD_DIT)]);
    await world.service.load({ keys: [OLD_DIT], cause: actCause('auto', AT) });
    await settle();

    world.config.setAutoLoad({ llm: false }); // a settings change: every part's switch is read again
    const status = await world.service.status({ fresh: true });
    expect(status.parts.find((one) => one.key === OLD_DIT)?.auto).toBe(true);

    world.service.choose([own(NEW_DIT)]);
    expect(await switchTo(world, [NEW_DIT])).toEqual([OLD_DIT]);
  });
});

describe('a bare engine', () => {
  it('stays up after the last part leaves and stops after the idle-out time', async () => {
    const world = await heldWorld([part(KREA, ['krea'])]);
    await world.service.unloadAtTurn({
      keys: [KREA],
      to: 'none',
      cause: actCause('user', AT),
    });
    await settle();
    expect(world.engine.held.size).toBe(0);

    world.advance(29 * 60_000);
    await settle();
    expect(world.stops()).toBe(0);

    world.advance(2 * 60_000);
    await settle();
    expect(world.stops()).toBe(1);
  });

  it('counts the idle-out from the last change of the queue: a job that ran on the bare engine starts it over', async () => {
    const world = await heldWorld([part(KREA, ['krea'])]);
    await world.service.unloadAtTurn({ keys: [KREA], to: 'none', cause: actCause('user', AT) });
    await settle();

    world.advance(20 * 60_000);
    world.demand.setNeeded([]); // a job on no part of ours ended
    await settle();
    world.advance(11 * 60_000);
    await settle();
    expect(world.stops()).toBe(0);

    world.advance(20 * 60_000);
    await settle();
    expect(world.stops()).toBe(1);
  });
});

describe('a text encoder whose place switches between the card and the processor', () => {
  const QWEN = 'diffusion:cccccccccccccccc';
  const ENCODER_ON_CARD = 'textEncoder:cccccccccccccccc';
  const ENCODER_ON_CPU = 'textEncoder:dddddddddddddddd';
  /** The encoder as the chosen set names it on `device`: one file, its key the loader's on that device. */
  const encoder = (device: ChosenPart['device']): ChosenPart => ({
    ...part(device === 'cpu' ? ENCODER_ON_CPU : ENCODER_ON_CARD, ['qwen']),
    spec: {
      key: device === 'cpu' ? ENCODER_ON_CPU : ENCODER_ON_CARD,
      role: 'textEncoder',
      class: 'CLIPLoader',
      file: 'qwen_encoder.safetensors',
    },
    device,
    cpuAllowed: true,
    gpuKey: ENCODER_ON_CARD,
  });
  const onCard = [part(QWEN, ['qwen']), encoder('gpu')];
  const onCpu = [part(QWEN, ['qwen']), encoder('cpu')];
  const encodersHeld = (world: Awaited<ReturnType<typeof heldWorld>>): string[] =>
    [...world.engine.held.keys()].filter((key) => key.startsWith('textEncoder:'));

  it('holds the encoder’s file once when a job loads it after the switch', async () => {
    const world = await heldWorld(onCard);
    world.service.choose(onCpu);
    await settle();

    await switchTo(world, [QWEN, ENCODER_ON_CPU]);
    await world.service.load({ keys: [ENCODER_ON_CPU], cause: actCause('auto', AT, 'job') });
    await settle();

    expect(encodersHeld(world)).toEqual([ENCODER_ON_CPU]);
    expect(world.service.recent(ENCODER_ON_CARD).at(-1)?.cause.kind).toBe('settings');
  });

  it('keeps the old key’s hold while a job uses it, and ends it after that job', async () => {
    const world = await heldWorld(onCard);
    world.turn.hold(); // the job holds the GPU lane
    world.demand.setNeeded([QWEN, ENCODER_ON_CARD]);
    world.service.setUse(ENCODER_ON_CARD, { kind: 'job', jobId: 'job_0000000001', loras: 0 });
    world.service.choose(onCpu);
    await settle();
    expect(encodersHeld(world)).toEqual([ENCODER_ON_CARD]);

    world.service.setUse(ENCODER_ON_CARD, null);
    world.demand.setNeeded([]);
    world.turn.endHold();
    await settle();
    expect(encodersHeld(world)).toEqual([]);
    expect(world.engine.calls.releases).toEqual([ENCODER_ON_CARD]);
  });
});

describe('the helper and the engine’s parts stay apart', () => {
  const llmPart = (): ChosenPart => ({
    spec: { key: 'llm', role: 'llm', class: 'llm' },
    name: 'Qwen',
    models: [],
    device: 'gpu',
    sizeMb: 3000,
    sizeFrom: 'file',
    auto: true,
  });

  it('a switch of diffusion model never touches the helper, and a restart of the helper never touches the engine’s parts', async () => {
    const world = await heldWorld([...KREA_SETUP, llmPart()]);
    expect(world.llm.state).toBe('ready');
    world.service.choose([...IDEOGRAM_SETUP, llmPart()]);

    await switchTo(world, [IDEOGRAM, IDEOGRAM_ENCODER, SHARED_VAE]);
    expect(world.llm.unloads).toBe(0);
    expect(world.llm.state).toBe('ready');

    const releases = world.engine.calls.releases.length;
    await world.service.load({ keys: ['llm'], cause: actCause('user', AT), restart: true });
    await settle();
    expect(world.llm.loads).toBe(2);
    expect(world.engine.calls.releases).toHaveLength(releases);
  });
});
