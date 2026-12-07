import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeEngineRegistry } from '../../engines/index.ts';
import { makeResolveImages } from '../../frames/index.ts';
import { makeLoraCatalog } from '../../loras/index.ts';
import {
  makeFakeAdapter,
  makeFakeEngine,
  makeFixedClock,
  makeMemoryAssets,
  makeMemoryEventBus,
  makeMemoryFrames,
  makeMemoryJobs,
  makeMemoryLoraFiles,
  makeMemoryLoraHashCache,
  makeMemoryLoraTriggers,
  makeMemoryProjects,
  makeMemoryThreads,
  makeMemoryTurns,
  makeScriptedSeeds,
  makeSequentialIds,
} from '../../testing/index.ts';
import { makeAdapterRegistry } from './adapter-registry.ts';
import { makeSubmitGeneration } from './submit-generation.ts';

import type { GenerationRequest, Project, Thread } from '@onart/contracts';

const PROJECT: Project = {
  id: 'prj_aaaaaaaaaa',
  slug: 'fern',
  name: 'fern',
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: 'E:\\out', wsl: '/mnt/e/out' },
  createdAt: '2026-10-16T11:00:00.000Z',
};
const THREAD: Thread = {
  id: 'thr_aaaaaaaaaa',
  projectId: PROJECT.id,
  slug: 'main',
  createdAt: '2026-10-16T11:00:00.000Z',
};
const REQUEST: GenerationRequest = {
  projectId: PROJECT.id,
  threadId: THREAD.id,
  model: 'fake-model',
  mode: 't2i',
  prompt: 'a coin',
  seeds: [5],
};

/** `generate.submit` over an engine entry that is, or is not, taken out of use. */
const setup = (suspended?: string) => {
  const clock = makeFixedClock('2026-10-16T12:00:00.000Z');
  const projects = makeMemoryProjects();
  projects.insert(PROJECT);
  const threads = makeMemoryThreads();
  threads.insert(THREAD);
  const turns = makeMemoryTurns();
  const jobs = makeMemoryJobs();
  const frames = makeMemoryFrames();
  const submit = makeSubmitGeneration({
    projects,
    threads,
    turns,
    jobs,
    frames,
    adapters: makeAdapterRegistry([makeFakeAdapter()]),
    engines: makeEngineRegistry([
      {
        engine: makeFakeEngine('fake', { writeOutput: () => undefined }),
        version: 'fake 1',
        lock: 'lock.none',
        usesGpu: false,
        ...(suspended === undefined ? {} : { suspended }),
      },
    ]),
    resolveImages: makeResolveImages({ frames, assets: makeMemoryAssets() }),
    resolveLoras: makeLoraCatalog({
      files: makeMemoryLoraFiles(),
      hashes: makeMemoryLoraHashCache(),
      triggers: makeMemoryLoraTriggers(),
      folders: () => [],
    }).resolve,
    seeds: makeScriptedSeeds(100),
    ids: makeSequentialIds(),
    clock,
    bus: makeMemoryEventBus(clock),
    enqueue: () => undefined,
  });
  return { submit, turns, jobs };
};

describe('generate.submit while an install has the engine out of use', () => {
  it('refuses with ENGINE_UNAVAILABLE and the reason, and stores nothing', async () => {
    const { submit, turns, jobs } = setup('the engine is being installed');

    await expect(submit(REQUEST)).rejects.toMatchObject({
      code: 'ENGINE_UNAVAILABLE',
      message: 'the engine is being installed',
    });
    expect(turns.rows).toEqual([]);
    expect(jobs.list({})).toEqual([]);
  });

  it('takes the same request when the entry is in use', async () => {
    const { submit } = setup();

    expect((await submit(REQUEST)).jobIds).toHaveLength(1);
  });
});
