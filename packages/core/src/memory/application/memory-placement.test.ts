import { describe, expect, it } from 'vitest';

import { makeMemoryEventBus } from '../../events/testing/index.ts';
import {
  makeFakeGpu,
  makeFakeMemory,
  makeFixedClock,
  makeManualTimers,
} from '../../system/testing/index.ts';
import { actCause } from '../domain/causes.ts';
import {
  chosenDiffusion,
  EMPTY_GPU,
  makeFakeDemand,
  makeFakeLlm,
  makeFakeMemoryConfig,
  makeFakeMemoryEngine,
  makeFakeProcessMemory,
  makeFakeTurn,
  ROOMY_RAM,
  settle,
} from '../testing/index.ts';

import { makeMemoryService } from './memory-service.ts';

import type { ChosenPart, MemoryService } from './memory-service.ts';
import type { GpuStatus, MemoryPartKey, MemoryStatus } from '@onart/contracts';

const START = '2026-10-25T10:00:00.000Z';
const AT = START;
const LEAD = actCause('user', AT);
const ALPHA = 'diffusion:aaaaaaaaaaaaaaaa';
const BETA = 'diffusion:bbbbbbbbbbbbbbbb';
const MODEL_MB = 6920;

/** A GPU with `freeMb` free and nothing else on it. */
const gpuWith = (freeMb: number): GpuStatus => ({ ...EMPTY_GPU, freeMb, foreign: [] });

/** The service over the fakes: the engine, the LLM and the demand are exposed, the clock stands still. */
const makeWorld = (
  options: { gpu?: GpuStatus; ram?: MemoryStatus; sizesMb?: Record<string, number> } = {},
) => {
  const clock = makeFixedClock(START);
  const engine = makeFakeMemoryEngine(options.sizesMb);
  const llm = makeFakeLlm();
  const demand = makeFakeDemand();
  const gpu = makeFakeGpu(options.gpu ?? EMPTY_GPU);
  const ram = makeFakeMemory(options.ram ?? ROOMY_RAM);
  const service: MemoryService = makeMemoryService({
    clock,
    timers: makeManualTimers(),
    events: makeMemoryEventBus(clock),
    gpu,
    ram,
    processes: makeFakeProcessMemory(),
    engine,
    llm,
    config: makeFakeMemoryConfig({ toRam: null, out: null }),
    demand,
    turn: makeFakeTurn(),
    stopEngine: () => Promise.resolve(),
  });
  return { service, engine, llm, demand, gpu, ram };
};

type World = ReturnType<typeof makeWorld>;

/** One part of a status by key. */
const partOf = async (service: MemoryService, key: string) =>
  (await service.status({ fresh: true })).parts.find((part) => part.key === key);

/** Chooses the parts and loads `key` with the placement `to`, then lets the lane run. */
const loadAs = async (
  world: World,
  to: 'vram' | 'ram' | 'auto',
  key: MemoryPartKey = ALPHA,
  chosen: readonly ChosenPart[] = [
    chosenDiffusion(ALPHA, MODEL_MB),
    chosenDiffusion(BETA, MODEL_MB),
  ],
) => {
  world.service.choose(chosen);
  const result = await world.service.load({ keys: [key], to, cause: LEAD });
  await settle();
  return result;
};

const HELPER = { sizeMb: 15000, sizeFrom: 'estimate' } as const;

/** The LLM as a chosen part, placed by its load. */
const helperChosen = (): ChosenPart => ({
  spec: { key: 'llm', role: 'llm', class: 'llm' },
  name: 'Qwen 3.8 27B',
  models: [],
  device: 'gpu',
  auto: true,
  ...HELPER,
});

describe('placements', () => {
  it('loads a part where its placement says: vram and ram as asked, auto in VRAM when it fits or room can be made', async () => {
    const vram = makeWorld();
    await loadAs(vram, 'vram');
    expect(await partOf(vram.service, ALPHA)).toMatchObject({ place: 'vram', placement: 'vram' });

    const ram = makeWorld();
    await loadAs(ram, 'ram');
    expect(await partOf(ram.service, ALPHA)).toMatchObject({ place: 'ram', placement: 'ram' });

    const fits = makeWorld();
    await loadAs(fits, 'auto');
    expect(await partOf(fits.service, ALPHA)).toMatchObject({ place: 'vram', placement: 'auto' });

    const tight = makeWorld({ gpu: gpuWith(MODEL_MB) }); // the part fits but not with the 1.5 GB reserve
    await loadAs(tight, 'auto');
    expect(await partOf(tight.service, ALPHA)).toMatchObject({ place: 'ram', placement: 'auto' });
  });

  it('a load of a held part moves it (F6): RAM to VRAM and back, the same placement does nothing', async () => {
    const world = makeWorld();
    await loadAs(world, 'ram');
    const moved = await world.service.load({ keys: [ALPHA], to: 'vram', cause: LEAD });
    await settle();
    expect(moved.started).toEqual([ALPHA]);
    expect(await partOf(world.service, ALPHA)).toMatchObject({ place: 'vram', placement: 'vram' });

    const again = await world.service.load({ keys: [ALPHA], to: 'vram', cause: LEAD });
    expect(again).toEqual({ started: [], refused: [] });
    await world.service.load({ keys: [ALPHA], to: 'ram', cause: LEAD });
    await settle();
    expect(await partOf(world.service, ALPHA)).toMatchObject({ place: 'ram', placement: 'ram' });
    expect(world.engine.calls.holds).toEqual([ALPHA, ALPHA]); // loaded once, moved up once
    expect(world.engine.calls.offloads).toEqual([ALPHA]);

    // «Авто» on a held part in RAM moves it up when it fits
    await world.service.load({ keys: [ALPHA], to: 'auto', cause: LEAD });
    await settle();
    expect(await partOf(world.service, ALPHA)).toMatchObject({ place: 'vram', placement: 'auto' });
    expect(world.engine.calls.holds).toHaveLength(3);

    // and sets only the placement when it cannot be made to fit: the part stays in RAM, nothing is refused
    const tight = makeWorld({ gpu: gpuWith(MODEL_MB), sizesMb: { [ALPHA]: MODEL_MB } });
    await loadAs(tight, 'ram');
    const stays = await tight.service.load({ keys: [ALPHA], to: 'auto', cause: LEAD });
    await settle();
    expect(stays).toEqual({ started: [], refused: [] });
    expect(await partOf(tight.service, ALPHA)).toMatchObject({ place: 'ram', placement: 'auto' });
    expect(tight.engine.calls.holds).toHaveLength(1);
  });

  it('a vram load makes room from auto parts and parks the auto helper, never a vram part; the park ends with an unload', async () => {
    const world = makeWorld({ gpu: gpuWith(20000) });
    const chosen = [chosenDiffusion(ALPHA, 5000), chosenDiffusion(BETA, MODEL_MB), helperChosen()];
    world.service.choose(chosen);
    await world.service.load({ keys: [ALPHA], to: 'auto', cause: LEAD });
    await world.service.load({ keys: ['llm'], to: 'auto', cause: LEAD });
    await settle();
    expect(await partOf(world.service, 'llm')).toMatchObject({
      state: 'loaded',
      placement: 'auto',
    });
    world.gpu.reading = gpuWith(3000); // the card is now full of the two

    await world.service.load({ keys: [BETA], to: 'vram', cause: LEAD });
    await settle();
    expect(world.engine.calls.offloads).toEqual([ALPHA]); // the auto part first, then the helper
    expect(world.llm.parks).toBe(1);
    expect(await partOf(world.service, 'llm')).toMatchObject({
      state: 'absent',
      parked: true,
      placement: 'auto',
      cause: { kind: 'room', by: chosen[1]?.name },
    });
    expect(await partOf(world.service, BETA)).toMatchObject({ placement: 'vram', place: 'vram' });

    await world.service.unload({ keys: ['llm'], to: 'none', cause: LEAD });
    await settle();
    expect(await partOf(world.service, 'llm')).toMatchObject({
      state: 'absent',
      parked: false,
      placement: null,
    });
    expect(world.llm.unloads).toBe(1);
  });

  it('parkLlm parks only an auto helper', async () => {
    const world = makeWorld();
    world.service.choose([helperChosen()]);
    await world.service.load({ keys: ['llm'], to: 'vram', cause: LEAD });
    await settle();
    expect(await world.service.parkLlm(actCause('room', AT, 'a model'))).toBe(false);
    expect(world.llm.parks).toBe(0);

    await world.service.load({ keys: ['llm'], to: 'auto', cause: LEAD });
    await settle();
    expect(await world.service.parkLlm(actCause('room', AT, 'a model'))).toBe(true);
    expect(await partOf(world.service, 'llm')).toMatchObject({ parked: true, state: 'absent' });
  });

  it('puts the helper on the CPU for the placement ram, and moves it by restarting it', async () => {
    const world = makeWorld();
    world.service.choose([helperChosen()]);
    await world.service.load({ keys: ['llm'], to: 'ram', cause: LEAD });
    await settle();
    expect(world.llm.lastCpu).toBe(true);
    const status = await world.service.status({ fresh: true });
    expect(status.parts.find((part) => part.key === 'llm')).toMatchObject({
      place: 'ram',
      placement: 'ram',
    });
    expect(status.ram?.onartMb).toBe(15000);

    await world.service.load({ keys: ['llm'], to: 'vram', cause: LEAD });
    await settle();
    expect(world.llm.loads).toBe(2);
    expect(world.llm.lastCpu).toBe(false);
    expect(await partOf(world.service, 'llm')).toMatchObject({ place: 'vram', placement: 'vram' });
  });
});

describe('room for the helper started by a call', () => {
  it('steps the auto parts to RAM, the user’s 16,4 GB model in a 6 GB gap for a 10,6 GB helper, and leaves a vram part alone', async () => {
    const auto = makeWorld({ gpu: gpuWith(24000), sizesMb: { [ALPHA]: 16400 } });
    await loadAs(auto, 'auto', ALPHA, [chosenDiffusion(ALPHA, 16400)]);
    expect(await partOf(auto.service, ALPHA)).toMatchObject({ place: 'vram' });
    auto.gpu.reading = gpuWith(6000);
    await auto.service.makeRoomForLlm(10600);
    expect(auto.engine.calls.offloads).toEqual([ALPHA]);
    expect(await partOf(auto.service, ALPHA)).toMatchObject({
      place: 'ram',
      cause: { kind: 'room' },
    });

    const placed = makeWorld({ gpu: gpuWith(24000), sizesMb: { [ALPHA]: 16400 } });
    await loadAs(placed, 'vram', ALPHA, [chosenDiffusion(ALPHA, 16400)]);
    placed.gpu.reading = gpuWith(6000);
    await placed.service.makeRoomForLlm(10600);
    expect(placed.engine.calls.offloads).toEqual([]);
  });
});

describe('room for the helper at the turn of its own load', () => {
  it("steps an auto part to RAM when the helper's start asks for room from inside its load item, though the part came into VRAM after the load was queued", async () => {
    const world = makeWorld({ gpu: gpuWith(23000), sizesMb: { [ALPHA]: 8900 } });
    world.service.choose([chosenDiffusion(ALPHA, 8900), { ...helperChosen(), sizeMb: 10600 }]);
    await world.service.load({ keys: [ALPHA], to: 'ram', cause: LEAD });
    await settle();
    await world.service.load({ keys: [ALPHA], to: 'auto', cause: LEAD }); // placed auto, still in RAM
    await settle();
    expect(world.engine.calls.offloads).toEqual([]);

    // the load of the helper is queued with room to spare; while its lease waits behind a frame, the engine brings the
    // encoder up for the frame's stage and leaves it in VRAM: at the lease's turn the room is short
    world.llm.load = async (): Promise<void> => {
      await world.engine.hold(
        [{ key: ALPHA, role: 'textEncoder', class: 'CLIPLoader' }],
        'vram',
        new AbortController().signal,
      );
      world.gpu.reading = gpuWith(2100);
      await world.service.makeRoomForLlm(10600); // what the runtime's room check asks at its turn
      world.llm.state = 'ready';
      world.llm.vramMb = 10600;
    };
    const result = await world.service.load({ keys: ['llm'], to: 'auto', cause: LEAD });
    await settle();
    expect(result).toMatchObject({ started: ['llm'], refused: [] });
    expect(world.engine.calls.offloads).toEqual([ALPHA]);
    expect(await partOf(world.service, ALPHA)).toMatchObject({
      place: 'ram',
      cause: { kind: 'room', by: 'Qwen 3.8 27B' },
    });
    expect(await partOf(world.service, 'llm')).toMatchObject({ state: 'loaded' });
  });
});

describe('a helper load waiting for its lease holds no lane turn', () => {
  it('an OOM recovery offloads while the helper’s start waits behind the frame, and the part reads loading until the server is up', async () => {
    const world = makeWorld({ gpu: gpuWith(23000), sizesMb: { [ALPHA]: 8900 } });
    world.service.choose([chosenDiffusion(ALPHA, 8900), { ...helperChosen(), sizeMb: 10600 }]);
    await world.service.load({ keys: [ALPHA], to: 'vram', cause: LEAD });
    await settle();
    let up: () => void = () => undefined;
    world.llm.load = () =>
      new Promise<void>((resolve) => {
        up = () => {
          world.llm.state = 'ready';
          world.llm.vramMb = 10600;
          resolve();
        };
      });
    await world.service.load({ keys: ['llm'], to: 'auto', cause: LEAD });
    await settle();

    // the frame hit OOM: the recovery steps its parts to RAM through the lane, behind nothing
    await world.service.unload({ keys: [ALPHA], to: 'ram', cause: LEAD });
    await settle();
    expect(world.engine.calls.offloads).toEqual([ALPHA]);
    expect(await partOf(world.service, 'llm')).toMatchObject({ state: 'loading' });

    up();
    await settle();
    expect(await partOf(world.service, 'llm')).toMatchObject({ state: 'loaded' });
  });
});

describe('a cancel of the helper start', () => {
  it('leaves the part absent, aborts the start and frees the lane; the start made no room of its own', async () => {
    const world = makeWorld({ gpu: gpuWith(24000), sizesMb: { [ALPHA]: 16400 } });
    const helper = { ...helperChosen(), sizeMb: 10600 };
    world.service.choose([chosenDiffusion(ALPHA, 16400), chosenDiffusion(BETA, 1024), helper]);
    await world.service.load({ keys: [ALPHA], to: 'auto', cause: LEAD });
    await settle();
    world.gpu.reading = gpuWith(6000); // short: its lease steps the auto part to RAM at its own turn (`makeRoomForLlm`)
    await world.service.status({ fresh: true });
    let signal: AbortSignal | undefined;
    world.llm.load = (given) => ((signal = given), new Promise<void>(() => undefined));
    await world.service.load({ keys: ['llm'], to: 'auto', cause: LEAD });
    await settle();
    expect(world.engine.calls.offloads).toEqual([]); // the load item touched no engine part: it is no act at the GPU's turn
    expect(world.service.cancel('llm')).toBe(true);
    await settle();
    expect(await partOf(world.service, 'llm')).toMatchObject({ state: 'absent' });
    expect(signal?.aborted).toBe(true);
    await world.service.load({ keys: [BETA], to: 'ram', cause: LEAD });
    await settle();
    expect(await partOf(world.service, BETA)).toMatchObject({ state: 'loaded', place: 'ram' });
  });
});

describe('RAM under «Автоматично»', () => {
  const small = (): World =>
    makeWorld({ gpu: gpuWith(2000), sizesMb: { [ALPHA]: 1000, [BETA]: 1000 } });
  const parts = (auto: boolean): ChosenPart[] => [
    { ...chosenDiffusion(ALPHA, 1000), auto },
    { ...chosenDiffusion(BETA, 1000), auto },
  ];

  it('releases the least recently used auto part when RAM is short, and refuses when the type is manual', async () => {
    const auto = small();
    await loadAs(auto, 'auto', ALPHA, parts(true)); // no room in VRAM: it sits in RAM
    auto.ram.reading = { totalMb: 65536, freeMb: 2500 };
    const result = await auto.service.load({ keys: [BETA], to: 'auto', cause: LEAD });
    await settle();
    expect(result.started).toEqual([BETA]);
    expect(auto.engine.calls.releases).toEqual([ALPHA]);
    expect(auto.service.recent(ALPHA).at(-1)).toMatchObject({
      to: 'absent',
      cause: { kind: 'room', by: BETA },
    });

    const manual = small();
    await loadAs(manual, 'auto', ALPHA, parts(false));
    manual.ram.reading = { totalMb: 65536, freeMb: 2500 };
    const refused = await manual.service.load({ keys: [BETA], to: 'auto', cause: LEAD });
    expect(refused.refused[0]).toMatchObject({ code: 'NO_ROOM', room: { note: 'no-ram' } });
    expect(manual.engine.calls.releases).toEqual([]);
  });
});

describe('restore', () => {
  it('puts a part back on its placement after the last job that needs it, and leaves auto where it is', async () => {
    const world = makeWorld();
    world.service.choose([chosenDiffusion(ALPHA, MODEL_MB), chosenDiffusion(BETA, MODEL_MB)]);
    await world.service.load({ keys: [ALPHA, BETA], to: 'ram', cause: LEAD });
    await settle();
    await world.service.load({ keys: [BETA], to: 'auto', cause: LEAD });
    // a job needs both and the engine moves them to VRAM to work
    world.demand.setNeeded([ALPHA, BETA]);
    await world.engine.hold(
      [{ key: ALPHA, role: 'diffusion', class: 'UNETLoader' }],
      'vram',
      new AbortController().signal,
    );
    await world.engine.hold(
      [{ key: BETA, role: 'diffusion', class: 'UNETLoader' }],
      'vram',
      new AbortController().signal,
    );
    await world.service.status({ fresh: true });
    expect(world.engine.calls.offloads).toEqual([]);

    world.demand.setNeeded([]); // the last job ended
    await settle();
    await settle();
    expect(world.engine.calls.offloads).toEqual([ALPHA]); // placed ram: back; auto: left in VRAM
    expect(world.service.recent(ALPHA).at(-1)).toMatchObject({ cause: { kind: 'restore' } });
  });
});

describe('a part placed in RAM rests in RAM', () => {
  it('the engine brings it up for its stage and the row shows the live split; once no queued or running job needs it, it is stepped back to RAM', async () => {
    const ENCODER_MB = 8917;
    const world = makeWorld({ sizesMb: { [ALPHA]: ENCODER_MB } });
    world.service.choose([chosenDiffusion(ALPHA, ENCODER_MB)]);
    await world.service.load({ keys: [ALPHA], to: 'ram', cause: LEAD });
    await settle();
    expect(await partOf(world.service, ALPHA)).toMatchObject({ place: 'ram', placement: 'ram' });

    // a frame is queued and runs: the engine loads the encoder to the GPU for its stage, ComfyUI leaves 6.1 GB of it there
    world.demand.setNeeded([ALPHA]);
    await world.engine.hold(
      [{ key: ALPHA, role: 'diffusion', class: 'UNETLoader' }],
      'vram',
      new AbortController().signal,
    );
    const held = world.engine.held.get(ALPHA);
    if (held !== undefined) {
      world.engine.held.set(ALPHA, { ...held, vramBytes: 6246 * 1024 * 1024 });
    }
    expect(await partOf(world.service, ALPHA)).toMatchObject({
      place: 'split',
      placement: 'ram',
      vramMb: 6246,
    });
    world.demand.setNeeded([ALPHA]); // the next frame of the queue still needs it
    await settle();
    expect(world.engine.calls.offloads).toEqual([]);

    world.demand.setNeeded([]); // the last frame ended
    await settle();
    await settle();
    expect(world.engine.calls.offloads).toEqual([ALPHA]);
    expect(await partOf(world.service, ALPHA)).toMatchObject({
      place: 'ram',
      placement: 'ram',
      cause: { kind: 'restore' },
    });
  });
});

describe('figures', () => {
  it('reads RAM as what is not in VRAM, the place by its thresholds, and what Onart holds in RAM', async () => {
    const world = makeWorld({ sizesMb: { [ALPHA]: 6920, [BETA]: 8917 } });
    world.service.choose([chosenDiffusion(ALPHA, 6920), chosenDiffusion(BETA, 8917)]);
    await world.service.load({ keys: [ALPHA], to: 'vram', cause: LEAD });
    await world.service.load({ keys: [BETA], to: 'ram', cause: LEAD });
    await settle();
    // a split part: the engine holds 4 GB of the first one in VRAM
    const held = world.engine.held.get(ALPHA);
    if (held !== undefined) {
      world.engine.held.set(ALPHA, { ...held, vramBytes: 4096 * 1024 * 1024 });
    }
    const status = await world.service.status({ fresh: true });
    const alpha = status.parts.find((part) => part.key === ALPHA);
    const beta = status.parts.find((part) => part.key === BETA);
    expect(alpha).toMatchObject({ place: 'split', vramMb: 4096, ramMb: 6920 - 4096 });
    expect(beta).toMatchObject({ place: 'ram', vramMb: 0, ramMb: 8917 });
    expect(status.ram?.onartMb).toBe(6920 - 4096 + 8917);
  });
});
