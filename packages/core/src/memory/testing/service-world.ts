// A memory service over the memory module's fakes, for the tests of the service.

import { makeMemoryEventBus } from '../../events/testing/index.ts';
import {
  makeFakeGpu,
  makeFakeMemory,
  makeFixedClock,
  makeManualTimers,
} from '../../system/testing/index.ts';
import { makeMemoryService } from '../application/memory-service.ts';
import {
  EMPTY_GPU,
  makeFakeDemand,
  makeFakeLlm,
  makeFakeMemoryConfig,
  makeFakeMemoryEngine,
  makeFakeProcessMemory,
  makeFakeTurn,
  ROOMY_RAM,
} from './index.ts';

import type { MemoryService } from '../application/memory-service.ts';
import type { GpuTurn } from '../application/ports.ts';
import type { IdleMinutes } from '../domain/idle.ts';
import type { GpuStatus, MemoryStatus } from '@onart/contracts';

/** The start of the world's clock. */
export const SERVICE_WORLD_START = '2026-10-24T10:00:00.000Z';

/** The memory service over the fakes, its clock and timers moved together by `advance`, and its fakes exposed. */
export const makeServiceWorld = (options: {
  readonly gpu?: GpuStatus;
  readonly idle?: IdleMinutes;
  readonly sizesMb?: Record<string, number>;
  readonly ram?: MemoryStatus;
  /** A turn of its own instead of the fake with no job on the lane. */
  readonly turn?: GpuTurn;
}) => {
  const clock = makeFixedClock(SERVICE_WORLD_START);
  const timers = makeManualTimers();
  const gpu = makeFakeGpu(options.gpu ?? EMPTY_GPU);
  const ram = makeFakeMemory(options.ram ?? ROOMY_RAM);
  const processes = makeFakeProcessMemory();
  const engine = makeFakeMemoryEngine(options.sizesMb);
  const llm = makeFakeLlm();
  const demand = makeFakeDemand();
  const fakeTurn = makeFakeTurn();
  const turn = options.turn ?? fakeTurn;
  const events = makeMemoryEventBus(clock);
  const config = makeFakeMemoryConfig(options.idle ?? { toRam: 10, out: 30 });
  let stopped = 0;
  const service: MemoryService = makeMemoryService({
    clock,
    timers,
    events,
    gpu,
    ram,
    processes,
    engine,
    llm,
    config,
    demand,
    turn,
    stopEngine: () => {
      stopped += 1;
      return Promise.resolve();
    },
  });
  let elapsed = 0;
  return {
    service,
    timers,
    engine,
    llm,
    demand,
    turn: fakeTurn,
    /** The process table the RAM's share reads; none until a test sets `reading`. */
    processes,
    /** The settings the memory reads: a setter changes a switch or a place and calls the listeners. */
    config,
    gpu,
    /** The RAM probe: set `reading` to change the PC's free memory. */
    ram,
    events,
    advance: (ms: number): void => {
      elapsed += ms;
      clock.set(new Date(Date.parse(SERVICE_WORLD_START) + elapsed).toISOString());
      timers.advance(ms);
    },
    /** How many times the engine process was stopped. */
    stops: (): number => stopped,
  };
};
