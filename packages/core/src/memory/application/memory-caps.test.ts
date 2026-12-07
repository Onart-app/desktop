import { describe, expect, it } from 'vitest';

import { makeMemoryEventBus } from '../../events/testing/index.ts';
import {
  makeFakeGpu,
  makeFakeMemory,
  makeFixedClock,
  makeManualTimers,
} from '../../system/testing/index.ts';
import { actCause } from '../domain/causes.ts';
import { decideRoom } from '../domain/room.ts';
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

import type { MemoryService } from './memory-service.ts';
import type { GpuStatus, MemoryPartKey } from '@onart/contracts';

// The studio's memory ceilings: a PC with a 24 GB card and 64 GB of RAM, the studio given less of either.

const START = '2026-10-25T10:00:00.000Z';
const LEAD = actCause('user', START);
const ALPHA = 'diffusion:aaaaaaaaaaaaaaaa';
const BETA = 'diffusion:bbbbbbbbbbbbbbbb';
const GB = 1024;

/** The whole card free: the PC itself has all 24 GB to give. */
const WHOLE_CARD: GpuStatus = { ...EMPTY_GPU, totalMb: 24 * GB, freeMb: 24 * GB, foreign: [] };

const makeWorld = (sizesMb: Record<string, number>) => {
  const clock = makeFixedClock(START);
  const engine = makeFakeMemoryEngine(sizesMb);
  const config = makeFakeMemoryConfig({ toRam: null, out: null });
  const gpu = makeFakeGpu(WHOLE_CARD);
  const service: MemoryService = makeMemoryService({
    clock,
    timers: makeManualTimers(),
    events: makeMemoryEventBus(clock),
    gpu,
    ram: makeFakeMemory(ROOMY_RAM),
    processes: makeFakeProcessMemory(),
    engine,
    llm: makeFakeLlm(),
    config,
    demand: makeFakeDemand(),
    turn: makeFakeTurn(),
    stopEngine: () => Promise.resolve(),
  });
  return { service, engine, config, gpu };
};

const partOf = async (service: MemoryService, key: string) =>
  (await service.status({ fresh: true })).parts.find((part) => part.key === key);

const loadTo = async (
  world: ReturnType<typeof makeWorld>,
  key: MemoryPartKey,
  to: 'vram' | 'auto',
) => {
  const result = await world.service.load({ keys: [key], to, cause: LEAD });
  await settle();
  return result;
};

describe('the studio’s VRAM ceiling', () => {
  it('judges a load as on a card of the ceiling’s size: a part that needs more is refused, one that fits goes', async () => {
    const world = makeWorld({ [ALPHA]: 14 * GB, [BETA]: 8 * GB });
    world.config.setCaps({ vramMb: 12 * GB });
    world.service.choose([chosenDiffusion(ALPHA, 14 * GB), chosenDiffusion(BETA, 8 * GB)]);

    const refused = await loadTo(world, ALPHA, 'vram'); // 14 GB × 1.1 + 1.5 GB > 12 GB, though the card is free
    expect(refused.refused[0]).toMatchObject({ room: { note: 'no-vram', fixed: true } });

    await loadTo(world, BETA, 'vram'); // 8 GB × 1.1 + 1.5 GB fits within 12 GB
    expect(await partOf(world.service, BETA)).toMatchObject({ place: 'vram' });
  });

  it('counts what the studio already holds against the ceiling, not only the card’s free VRAM', async () => {
    const world = makeWorld({ [ALPHA]: 6 * GB, [BETA]: 6 * GB });
    world.config.setCaps({ vramMb: 12 * GB });
    world.service.choose([chosenDiffusion(ALPHA, 6 * GB), chosenDiffusion(BETA, 6 * GB)]);
    await loadTo(world, ALPHA, 'vram');
    world.gpu.reading = { ...WHOLE_CARD, freeMb: 24 * GB - 6 * GB };

    const room = await world.service.room([]);
    // 12 GB less the 6 GB held: the second part (6 GB × 1.1 + 1.5 GB) does not fit, though 18 GB of the card is free
    expect(decideRoom({ kind: 'engine', needMb: 6 * GB, to: 'vram' }, room).go).toBe(false);
  });

  it('holds a job’s gate to the ceiling', async () => {
    const world = makeWorld({});
    world.config.setCaps({ vramMb: 4 * GB });
    const room = await world.service.room([]);
    expect(decideRoom({ kind: 'gate', floorMb: 6 * GB, workMb: 0 }, room).go).toBe(false);
    world.config.setCaps({ vramMb: null });
    expect(
      decideRoom({ kind: 'gate', floorMb: 6 * GB, workMb: 0 }, await world.service.room([])).go,
    ).toBe(true);
  });

  it('unloads nothing when it drops below what is loaded, and the next load keeps within it', async () => {
    const world = makeWorld({ [ALPHA]: 8 * GB, [BETA]: 4 * GB });
    world.service.choose([chosenDiffusion(ALPHA, 8 * GB), chosenDiffusion(BETA, 4 * GB)]);
    await loadTo(world, ALPHA, 'vram');
    world.gpu.reading = { ...WHOLE_CARD, freeMb: 24 * GB - 8 * GB };

    world.config.setCaps({ vramMb: 4 * GB });
    expect(await partOf(world.service, ALPHA)).toMatchObject({ state: 'loaded', place: 'vram' });
    expect(world.engine.calls.releases).toEqual([]);
    expect(world.engine.calls.offloads).toEqual([]);

    const next = await loadTo(world, BETA, 'auto'); // «Авто» never refuses for VRAM: it is built in RAM
    expect(next.refused).toEqual([]);
    expect(await partOf(world.service, BETA)).toMatchObject({ place: 'ram' });
    expect(await partOf(world.service, ALPHA)).toMatchObject({ state: 'loaded', place: 'vram' });
  });

  it('says whether the helper’s start stays within the ceiling', async () => {
    const world = makeWorld({});
    expect(await world.service.llmWithinVramCap(20 * GB)).toBe(true);
    world.config.setCaps({ vramMb: 8 * GB });
    expect(await world.service.llmWithinVramCap(6 * GB)).toBe(true);
    expect(await world.service.llmWithinVramCap(10 * GB)).toBe(false);
  });
});

describe('the studio’s RAM ceiling', () => {
  it('judges a RAM load against the ceiling: a fixed RAM place is refused when the ceiling leaves no room', async () => {
    const world = makeWorld({ [ALPHA]: 10 * GB });
    world.config.setCaps({ ramMb: 8 * GB });
    world.service.choose([chosenDiffusion(ALPHA, 10 * GB)]);
    const refused = await world.service.load({ keys: [ALPHA], to: 'ram', cause: LEAD });
    expect(refused.refused[0]).toMatchObject({ room: { note: 'no-ram', fixed: true } });
  });
});
