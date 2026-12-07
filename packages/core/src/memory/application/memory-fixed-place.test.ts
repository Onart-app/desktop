import { describe, expect, it } from 'vitest';

import { actCause } from '../domain/causes.ts';
import { chosenDiffusion, EMPTY_GPU, settle } from '../testing/index.ts';
import { makeServiceWorld } from '../testing/service-world.ts';

import type { GpuStatus, MemoryPartKey } from '@onart/contracts';

// «Авто» and a place the user fixed: what each may take, and what a fixed place that does not fit answers.

const LEAD = actCause('user', '2026-10-25T10:00:00.000Z');
const ALPHA = 'diffusion:aaaaaaaaaaaaaaaa';
const BETA = 'diffusion:bbbbbbbbbbbbbbbb';
const MODEL_MB = 6920;

/** A GPU with `freeMb` free and nothing else on it. */
const gpuWith = (freeMb: number): GpuStatus => ({ ...EMPTY_GPU, freeMb, foreign: [] });

const makeWorld = (options: Parameters<typeof makeServiceWorld>[0]) => makeServiceWorld(options);
type World = ReturnType<typeof makeWorld>;

/** One part of a status by key. */
const partOf = async (service: World['service'], key: MemoryPartKey) =>
  (await service.status({ fresh: true })).parts.find((part) => part.key === key);

/** Chooses the parts and loads `key` with the placement `to`, then lets the lane run. */
const loadAs = async (
  world: World,
  to: 'vram' | 'ram' | 'auto',
  key: MemoryPartKey,
  chosen: Parameters<World['service']['choose']>[0],
) => {
  world.service.choose(chosen);
  await world.service.load({ keys: [key], to, cause: LEAD });
  await settle();
};

describe('«Авто» and a fixed place', () => {
  /** ALPHA (5000) held `auto`, the card then full of it: 5000 MB free, which BETA (6920) needs room beside. */
  const fullOfAlpha = async () => {
    const world = makeWorld({
      gpu: gpuWith(20000),
      sizesMb: { [ALPHA]: 5000, [BETA]: MODEL_MB },
    });
    await loadAs(world, 'auto', ALPHA, [
      chosenDiffusion(ALPHA, 5000),
      chosenDiffusion(BETA, MODEL_MB),
    ]);
    world.gpu.reading = gpuWith(5000);
    return world;
  };

  it('«Авто» frees room by stepping an idle «Авто» part to RAM and takes VRAM', async () => {
    const world = await fullOfAlpha();
    await world.service.load({ keys: [BETA], to: 'auto', cause: LEAD });
    await settle();
    expect(world.engine.calls.offloads).toEqual([ALPHA]);
    expect(await partOf(world.service, ALPHA)).toMatchObject({ place: 'ram', placement: 'auto' });
    expect(await partOf(world.service, BETA)).toMatchObject({ place: 'vram', placement: 'auto' });
  });

  it('a `vram` that does not fit is an explicit error, never a split: nothing moves and nothing loads', async () => {
    const world = makeWorld({ gpu: gpuWith(MODEL_MB) });
    world.service.choose([chosenDiffusion(ALPHA, MODEL_MB)]);
    const result = await world.service.load({ keys: [ALPHA], to: 'vram', cause: LEAD });
    await settle();
    expect(result.started).toEqual([]);
    expect(result.refused[0]).toMatchObject({
      code: 'NO_ROOM',
      room: { note: 'no-vram', fixed: true },
    });
    expect(world.engine.calls.holds).toEqual([]);
    expect(await partOf(world.service, ALPHA)).toMatchObject({ state: 'absent' });

    // «Авто» of the same part, on the same card, is never refused for VRAM: it is built in RAM
    await world.service.load({ keys: [ALPHA], to: 'auto', cause: LEAD });
    await settle();
    expect(await partOf(world.service, ALPHA)).toMatchObject({ place: 'ram', placement: 'auto' });
  });

  it('a `ram` that RAM cannot take is an explicit error too; «Авто» that RAM cannot take only waits', async () => {
    const world = makeWorld({ ram: { totalMb: 65536, freeMb: 3000 } });
    world.service.choose([chosenDiffusion(ALPHA, MODEL_MB), chosenDiffusion(BETA, MODEL_MB)]);
    const fixed = await world.service.load({ keys: [ALPHA], to: 'ram', cause: LEAD });
    expect(fixed.refused[0]).toMatchObject({ room: { note: 'no-ram', fixed: true } });
    const auto = await world.service.load({ keys: [BETA], to: 'auto', cause: LEAD });
    expect(auto.refused[0]?.room?.note).toBe('no-ram');
    expect(auto.refused[0]?.room?.fixed).toBeUndefined();
  });

  it('a fixed place steps aside a queued job’s «Авто» part rather than fail; «Авто» leaves that part alone', async () => {
    const world = await fullOfAlpha();
    world.demand.setNeeded([ALPHA]); // a queued job needs ALPHA

    await world.service.load({ keys: [BETA], to: 'auto', cause: LEAD });
    await settle();
    expect(world.engine.calls.offloads).toEqual([]); // spared: BETA is built in RAM instead
    expect(await partOf(world.service, BETA)).toMatchObject({ place: 'ram' });

    await world.service.load({ keys: [BETA], to: 'vram', cause: LEAD });
    await settle();
    expect(world.engine.calls.offloads).toEqual([ALPHA]);
    expect(await partOf(world.service, BETA)).toMatchObject({ place: 'vram', placement: 'vram' });
  });
});

describe('what a fixed place meets among others', () => {
  const MIB = 1024 * 1024;

  it('a job’s fixed part goes before its «Авто» part in one load, so the «Авто» part gives way and the job is not refused', async () => {
    const world = makeWorld({
      gpu: gpuWith(12000),
      sizesMb: { [ALPHA]: 5000, [BETA]: MODEL_MB },
    });
    world.service.choose([chosenDiffusion(ALPHA, 5000), chosenDiffusion(BETA, MODEL_MB)]);
    world.config.setPlace(BETA, 'vram');
    const result = await world.service.load({ keys: [ALPHA, BETA], cause: LEAD });
    await settle();
    expect(result.refused).toEqual([]);
    expect(await partOf(world.service, BETA)).toMatchObject({ place: 'vram' });
    expect(await partOf(world.service, ALPHA)).toMatchObject({ place: 'ram' });
  });

  it('a part placed `ram` that a job left on the card steps down for a fixed place, it is not in the way', async () => {
    const world = await (async () => {
      const made = makeWorld({ gpu: gpuWith(20000), sizesMb: { [ALPHA]: 5000, [BETA]: MODEL_MB } });
      await loadAs(made, 'ram', ALPHA, [
        chosenDiffusion(ALPHA, 5000),
        chosenDiffusion(BETA, MODEL_MB),
      ]);
      const held = made.engine.held.get(ALPHA);
      if (held !== undefined) {
        made.engine.held.set(ALPHA, { ...held, vramBytes: held.sizeBytes });
      }
      made.gpu.reading = gpuWith(5000);
      return made;
    })();
    const result = await world.service.load({ keys: [BETA], to: 'vram', cause: LEAD });
    await settle();
    expect(result.refused).toEqual([]);
    expect(world.engine.calls.offloads).toEqual([ALPHA]);
  });

  it('a split part moved up does not count its own VRAM as room it can make', async () => {
    const world = makeWorld({ gpu: gpuWith(2000), sizesMb: { [ALPHA]: 20000 } });
    await loadAs(world, 'auto', ALPHA, [chosenDiffusion(ALPHA, 20000)]);
    const held = world.engine.held.get(ALPHA);
    if (held !== undefined) {
      world.engine.held.set(ALPHA, { ...held, vramBytes: 15000 * MIB });
    }
    const result = await world.service.load({ keys: [ALPHA], to: 'vram', cause: LEAD });
    await settle();
    expect(world.engine.calls.offloads).toEqual([]);
    expect(result.refused[0]?.room).toMatchObject({ note: 'no-vram', fixed: true });
  });

  it('idle steps a part placed `ram` that stands on the card down to RAM, and never a part placed `vram`', async () => {
    const world = makeWorld({
      gpu: gpuWith(20000),
      idle: { toRam: 10, out: null },
      sizesMb: { [ALPHA]: 5000, [BETA]: MODEL_MB },
    });
    world.service.choose([chosenDiffusion(ALPHA, 5000), chosenDiffusion(BETA, MODEL_MB)]);
    await world.service.load({ keys: [ALPHA, BETA], to: 'vram', cause: LEAD });
    await settle();
    await world.service.status({ fresh: true });
    world.config.setPlace(ALPHA, 'ram'); // a setting moves nothing: the part stands on the card, placed `ram`
    expect(await partOf(world.service, ALPHA)).toMatchObject({ place: 'vram', placement: 'ram' });
    world.advance(11 * 60_000);
    await settle();
    expect(world.engine.calls.offloads).toEqual([ALPHA]);
  });

  it('a part that computes on the CPU and finds no RAM waits: its place is not a choice that fails a job', async () => {
    const world = makeWorld({ ram: { totalMb: 65536, freeMb: 3000 } });
    world.service.choose([{ ...chosenDiffusion(ALPHA, MODEL_MB), device: 'cpu' }]);
    const result = await world.service.load({ keys: [ALPHA], cause: LEAD });
    expect(result.refused[0]?.room?.note).toBe('no-ram');
    expect(result.refused[0]?.room?.fixed).toBeUndefined();
  });

  it('a `vram` short of both RAM and the card frees nothing for a load that is refused anyway', async () => {
    const world = makeWorld({
      gpu: gpuWith(20000),
      sizesMb: { [ALPHA]: 5000, [BETA]: 20000 },
    });
    await loadAs(world, 'auto', ALPHA, [
      chosenDiffusion(ALPHA, 5000),
      chosenDiffusion(BETA, 20000),
    ]);
    world.config.setAutoLoad({ diffusion: true });
    const held = world.engine.held.get(ALPHA);
    if (held !== undefined) {
      world.engine.held.set(ALPHA, { ...held, vramBytes: 0 });
    }
    world.gpu.reading = gpuWith(3000);
    world.ram.reading = { totalMb: 65536, freeMb: 18000 };
    await world.service.status({ fresh: true });
    const result = await world.service.load({ keys: [BETA], to: 'vram', cause: LEAD });
    await settle();
    expect(result.refused[0]?.room?.note).toBe('no-vram');
    expect(await partOf(world.service, ALPHA)).toMatchObject({ state: 'loaded' });
  });

  it('a `vram` that fits only with the allocator’s cache counted goes: the engine empties it for the load', async () => {
    const world = makeWorld({ gpu: gpuWith(5000), sizesMb: { [ALPHA]: MODEL_MB } });
    world.engine.reservedBytes = 6000 * MIB;
    world.service.choose([chosenDiffusion(ALPHA, MODEL_MB)]);
    const result = await world.service.load({ keys: [ALPHA], to: 'vram', cause: LEAD });
    await settle();
    expect(result.refused).toEqual([]);
    expect(await partOf(world.service, ALPHA)).toMatchObject({ place: 'vram' });
    expect((await world.service.status({ fresh: true })).gpu?.freeMb).toBe(5000); // the shown figure stays as read
  });

  it('a helper at «Авто» starts on the processor only when other programs hold the card; one fixed to `vram` is refused', async () => {
    const helper = {
      spec: { key: 'llm', role: 'llm', class: 'llm' },
      name: 'Qwen 3.8 27B',
      models: [],
      device: 'gpu',
      auto: true,
      sizeMb: 15000,
      sizeFrom: 'estimate',
    } as const;
    const auto = makeWorld({ gpu: gpuWith(4000) });
    auto.service.choose([{ ...helper, models: [] }]);
    const started = await auto.service.load({ keys: ['llm'], cause: LEAD });
    await settle();
    expect(started.refused).toEqual([]);
    expect(auto.llm.lastCpu).toBe(true);
    expect(await partOf(auto.service, 'llm')).toMatchObject({ place: 'ram', placement: 'auto' });

    const fixed = makeWorld({ gpu: gpuWith(4000) });
    fixed.service.choose([{ ...helper, models: [] }]);
    const refused = await fixed.service.load({ keys: ['llm'], to: 'vram', cause: LEAD });
    expect(refused.refused[0]?.code).toBe('NO_ROOM');
  });

  describe('the helper at «Авто»: the card first, and nothing moves without a need', () => {
    const chosenHelper = {
      spec: { key: 'llm', role: 'llm', class: 'llm' },
      name: 'Qwen 3.8 27B',
      models: [],
      device: 'gpu',
      auto: true,
      sizeMb: 15000,
      sizeFrom: 'estimate',
    } as const;

    /** ALPHA (16400) held `auto` on the card, the helper chosen, `freeMb` left free beside it. */
    const withAlpha = async (freeMb: number) => {
      const world = makeWorld({ gpu: gpuWith(24000), sizesMb: { [ALPHA]: 16400 } });
      await loadAs(world, 'auto', ALPHA, [
        chosenDiffusion(ALPHA, 16400),
        { ...chosenHelper, models: [] },
      ]);
      world.gpu.reading = gpuWith(freeMb);
      return world;
    };

    it('a queued job’s part on the card steps aside and the helper starts on the GPU: the queue’s order decides', async () => {
      const world = await withAlpha(6000);
      world.demand.setNeeded([ALPHA]);
      expect((await partOf(world.service, 'llm'))?.fit?.vram).toBe(true);

      const result = await world.service.load({ keys: ['llm'], cause: LEAD });
      await world.service.makeRoomForLlm(15000); // the helper's own turn asks for its room
      await settle();
      expect(result.refused).toEqual([]);
      expect(world.llm.lastCpu).toBe(false);
      expect(world.engine.calls.offloads).toEqual([ALPHA]);
      expect(await partOf(world.service, ALPHA)).toMatchObject({ place: 'ram', placement: 'auto' });
    });

    it('with room on the card nothing moves, and after the call the helper stays', async () => {
      const world = await withAlpha(20000);
      await world.service.load({ keys: ['llm'], cause: LEAD });
      await world.service.makeRoomForLlm(15000);
      await settle();
      world.demand.setNeeded(['llm']);
      world.demand.setNeeded([]);
      await settle();
      expect(world.llm.lastCpu).toBe(false);
      expect(world.engine.calls.offloads).toEqual([]);
      expect(world.llm.unloads).toBe(0);
      expect(await partOf(world.service, ALPHA)).toMatchObject({ place: 'vram' });
      expect(await partOf(world.service, 'llm')).toMatchObject({ state: 'loaded' });
    });
  });

  it('a change of a part’s place forgets the refusal of the old place', async () => {
    const world = makeWorld({ gpu: gpuWith(MODEL_MB) });
    world.service.choose([chosenDiffusion(ALPHA, MODEL_MB)]);
    await world.service.status({ fresh: true });
    await world.service.load({ keys: [ALPHA], to: 'vram', cause: LEAD });
    expect((await partOf(world.service, ALPHA))?.room?.fixed).toBe(true);
    world.config.setPlace(ALPHA, 'ram');
    expect((await partOf(world.service, ALPHA))?.room).toBeUndefined();
  });

  it("a procedure's part on a diffusion loader takes the helper models' place, an image model's part the image models'", async () => {
    const world = makeWorld({ gpu: gpuWith(20000) });
    world.config.setGroupPlace('diffusion', 'vram');
    world.config.setGroupPlace('aux', 'ram');
    world.service.choose([
      chosenDiffusion(ALPHA, MODEL_MB),
      { ...chosenDiffusion(BETA, MODEL_MB), loadType: 'aux' },
    ]);
    expect(await partOf(world.service, ALPHA)).toMatchObject({ where: 'vram' });
    expect(await partOf(world.service, BETA)).toMatchObject({ where: 'ram' });
  });
});
