import { describe, expect, it } from 'vitest';

import { makeMemoryEventBus } from '../../events/testing/index.ts';
import { flush, world } from '../../testing/llm-runtime-world.ts';
import {
  makeFakeGpu,
  makeFakeMemory,
  makeFixedClock,
  makeManualTimers,
} from '../../system/testing/index.ts';
import { actCause } from '../domain/causes.ts';
import {
  EMPTY_GPU,
  makeFakeDemand,
  makeFakeMemoryConfig,
  makeFakeMemoryEngine,
  makeFakeProcessMemory,
  ROOMY_RAM,
} from '../testing/index.ts';
import { makeMemoryService } from './memory-service.ts';

import type { LlmResidency } from './ports.ts';

const AT = '2026-10-24T10:00:00.000Z';

/** The memory service over the real runtime and scheduler of the llm-runtime world: the helper's load in the memory window. */
const makeHelperWorld = () => {
  const w = world();
  const clock = makeFixedClock(AT);
  const llm: LlmResidency = {
    read: () => {
      const status = w.runtime.status();
      return {
        name: 'Qwen3.5 4B',
        state: status.state,
        external: false,
        vramMb: null,
        stale: false,
        parked: w.runtime.parked(),
      };
    },
    load: (_signal, options) => w.runtime.load(options?.author, options),
    unload: () => w.runtime.unload(),
    park: () => w.runtime.park(),
  };
  const service = makeMemoryService({
    clock,
    timers: makeManualTimers(),
    events: makeMemoryEventBus(clock),
    gpu: makeFakeGpu(EMPTY_GPU),
    ram: makeFakeMemory(ROOMY_RAM),
    processes: makeFakeProcessMemory(),
    engine: makeFakeMemoryEngine({}),
    llm,
    config: makeFakeMemoryConfig({ toRam: 10, out: 30 }),
    demand: makeFakeDemand(),
    turn: { held: w.sched.scheduler.held, run: w.sched.scheduler.act },
    stopEngine: () => Promise.resolve(),
  });
  service.choose([
    {
      spec: { key: 'llm', role: 'llm', class: 'llm' },
      name: 'Qwen3.5 4B',
      models: [],
      device: 'gpu',
      auto: false,
      sizeMb: 4000,
      sizeFrom: 'estimate',
    },
  ]);
  return { w, service };
};

describe('a pause and the helper load of the memory window', () => {
  it('ends the part loaded after the resume and answers the call that waited behind the start', async () => {
    const { w, service } = makeHelperWorld();
    w.llama.scripts.push({ neverReady: true });
    await service.load({ keys: ['llm'], to: 'auto', cause: actCause('user', AT) });
    for (let hop = 0; hop < 200 && w.runtime.status().state !== 'starting'; hop += 1) {
      await Promise.resolve();
    }
    const answer = w.callHelper(1, () => Promise.resolve('hi'));

    // the scheduler's pause takes the memory's loads off first, then holds the leases
    expect(service.takeLoadsOff()).toBe(false);
    w.sched.scheduler.pause();
    await flush();
    expect(w.llama.runs[0]?.exited).toBe(true);
    expect((await service.status()).parts.find((part) => part.key === 'llm')).toMatchObject({
      state: 'loading',
    });

    w.sched.scheduler.resume();
    await expect(answer).resolves.toBe('hi');
    await flush();
    expect((await service.status()).parts.find((part) => part.key === 'llm')).toMatchObject({
      state: 'loaded',
    });
    expect(w.llama.runs).toHaveLength(2);
  });
});
