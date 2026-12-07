import { buildPostProcessJob, makeHeldGraph, makeStubMemory } from '@onart/infra/testing';

import type { EngineJob, EnginePostJob, LoaderTable } from '@onart/contracts';
import type { Engine, EnginePart } from '@onart/core';
import type { StubMemoryOptions } from '@onart/infra/testing';

/** What the fake engine's memory does with the parts it holds: the knobs of the test world, those of the stub engine's. */
export type FakeComfyMemoryOptions = StubMemoryOptions;

/**
 * The memory half of the engine port the fake takes (`parts`, `hold`, `offload`, `release`, `memory`), `clear` and `admit`
 * (the fake's `run` / `postProcess` make a job's parts held before they work).
 */
export type FakeComfyMemory = Required<
  Pick<Engine, 'parts' | 'ownFiles' | 'hold' | 'offload' | 'release' | 'memory'>
> & {
  readonly clear: () => void;
  /** Makes the parts of a job held: a part already held is left alone; an absent one loads to VRAM, or fails with `startAbsent`. */
  readonly admit: (job: EngineJob | EnginePostJob, signal: AbortSignal) => Promise<void>;
};

/**
 * The fake ComfyUI's memory (for world scenes): the parts a graph names come from the graph itself, keyed as the real
 * engine keys them (`held-graph.ts`), so a model the panel chooses is listed with its parts before any job; held parts are the
 * stub engine's registry (`stub-memory.ts`: records in a map, no GPU). Naming a part holds nothing (the real engine's `parts`
 * is pure): a part is held by a load or by a job's `admit`.
 */
export const makeFakeComfyMemory = (
  options: FakeComfyMemoryOptions,
  loaders: LoaderTable,
): FakeComfyMemory => {
  const held = makeStubMemory(options);
  const graphs = makeHeldGraph(loaders);
  const partsOf = (job: EngineJob | EnginePostJob): EnginePart[] =>
    graphs.partsOf('payload' in job ? job.payload : buildPostProcessJob(job).payload);
  return {
    parts: partsOf,
    ownFiles: (job) => graphs.ownFiles(job.payload),
    admit: (job, signal) => held.admit(partsOf(job), signal),
    hold: (parts, place, signal) => held.hold(parts, place, signal),
    offload: (keys) => {
      held.offload(keys);
      return Promise.resolve();
    },
    release: (keys) => {
      held.release(keys);
      return Promise.resolve();
    },
    memory: () => Promise.resolve(held.memory()),
    clear: () => {
      held.clear();
    },
  };
};
