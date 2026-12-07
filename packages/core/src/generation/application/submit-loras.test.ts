import { MAIN_WORKSPACE_ID } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeEngineRegistry } from '../../engines/index.ts';
import { makeResolveImages } from '../../frames/index.ts';
import { makeLoraCatalog } from '../../loras/index.ts';
import {
  FAKE_LORAS,
  emptyHeader,
  flux2LikeHeader,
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
  qwenLikeHeader,
  sha256OfText,
} from '../../testing/index.ts';
import { makeAdapterRegistry } from './adapter-registry.ts';
import { makeSubmitGeneration } from './submit-generation.ts';

import type { GenerationRequest } from '@onart/contracts';

const FOLDER = 'C:\\models\\loras';
const PROJECT = {
  id: 'prj_aaaaaaaaaa',
  slug: 'fern',
  name: 'fern',
  workspaceId: MAIN_WORKSPACE_ID,
  outputRoot: { win: 'E:\\out', wsl: '/mnt/e/out' },
  createdAt: '2026-10-16T11:00:00.000Z',
} as const;
const THREAD = {
  id: 'thr_aaaaaaaaaa',
  projectId: PROJECT.id,
  slug: 'main',
  createdAt: '2026-10-16T11:00:00.000Z',
} as const;
const REQUEST: GenerationRequest = {
  projectId: PROJECT.id,
  threadId: THREAD.id,
  model: 'fake-model',
  mode: 't2i',
  prompt: 'a coin',
  seeds: [5],
};

/** `generate.submit` for a fake model that takes LoRAs, over a catalog of three fake files. */
const setup = () => {
  const clock = makeFixedClock('2026-10-16T12:00:00.000Z');
  const projects = makeMemoryProjects();
  projects.insert(PROJECT);
  const threads = makeMemoryThreads();
  threads.insert(THREAD);
  const files = makeMemoryLoraFiles();
  files.put(`${FOLDER}\\style\\good.safetensors`, { header: qwenLikeHeader(), content: 'good' });
  files.put(`${FOLDER}\\other.safetensors`, { header: flux2LikeHeader(), content: 'x' });
  files.put(`${FOLDER}\\bare.safetensors`, { header: emptyHeader(), content: 'y' });
  const catalog = makeLoraCatalog({
    files,
    hashes: makeMemoryLoraHashCache(),
    triggers: makeMemoryLoraTriggers(),
    folders: () => [FOLDER],
  });
  const jobs = makeMemoryJobs();
  const turns = makeMemoryTurns();
  const frames = makeMemoryFrames();
  const submit = makeSubmitGeneration({
    projects,
    threads,
    turns,
    jobs,
    frames,
    adapters: makeAdapterRegistry([makeFakeAdapter(FAKE_LORAS)]),
    engines: makeEngineRegistry([
      {
        engine: makeFakeEngine('fake', { writeOutput: () => undefined }),
        version: 'fake 1',
        lock: 'lock.fake',
        usesGpu: false,
      },
    ]),
    resolveImages: makeResolveImages({ frames, assets: makeMemoryAssets() }),
    resolveLoras: catalog.resolve,
    seeds: makeScriptedSeeds(100),
    ids: makeSequentialIds(),
    clock,
    bus: makeMemoryEventBus(clock),
    enqueue: () => undefined,
  });
  return { submit, jobs, turns };
};

describe('generate.submit with LoRAs', () => {
  it('resolves a typed name to the catalog file, its hash and the default strength', async () => {
    const { submit, jobs } = setup();

    const result = await submit({ ...REQUEST, loras: [{ name: 'Style/GOOD' }] });

    expect(result.warnings).toEqual([]);
    expect(jobs.records[0]?.resolved.loras).toEqual([
      { name: 'style\\good.safetensors', sha256: sha256OfText('good'), strength: 1 },
    ]);
  });

  it('puts the LoRA and its strength into the frame key', async () => {
    const { submit, jobs } = setup();
    const keyOf = async (loras?: { name: string; strength?: number }[]) => {
      await submit({ ...REQUEST, ...(loras === undefined ? {} : { loras }) });
      return jobs.records.at(-1)?.key;
    };

    const keys = [
      await keyOf(),
      await keyOf([{ name: 'style/good' }]),
      await keyOf([{ name: 'style/good', strength: 0.5 }]),
    ];

    expect(new Set(keys).size).toBe(3);
  });

  it('warns, but accepts, a file it cannot recognise', async () => {
    const { submit } = setup();

    const result = await submit({ ...REQUEST, loras: [{ name: 'bare' }] });

    expect(result.warnings).toEqual([
      'The LoRA bare.safetensors was not recognised as made for Fake model',
    ]);
  });

  it.each([
    ['a LoRA that is not installed', [{ name: 'x' }], 'NOT_FOUND'],
    [
      'the same LoRA twice',
      [{ name: 'style/good' }, { name: 'style\\good.safetensors' }],
      'INVALID_INPUT',
    ],
    [
      'more LoRAs than the model takes',
      [{ name: 'a' }, { name: 'b' }, { name: 'c' }, { name: 'd' }],
      'UNSUPPORTED_BY_MODEL',
    ],
    ['a strength out of range', [{ name: 'style/good', strength: 3 }], 'UNSUPPORTED_BY_MODEL'],
  ])('refuses %s and stores nothing', async (_name, loras, code) => {
    const { submit, jobs, turns } = setup();

    await expect(submit({ ...REQUEST, loras })).rejects.toMatchObject({ code });
    expect(turns.rows).toEqual([]);
    expect(jobs.records).toEqual([]);
  });
});
