import { PROCEDURE_LOAD_TYPE } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeEngineRegistry } from '../../engines/index.ts';
import {
  FAKE_SOURCES,
  makeFakeAdapter,
  makeFakeEngine,
  makeScriptedSeeds,
  makeSequentialIds,
} from '../../testing/index.ts';
import { makeAdapterRegistry } from './adapter-registry.ts';
import { makeJobParts, makeModelParts } from './parts-job.ts';

import type { EnginePart } from '../../memory/index.ts';
import type { ModelAdapter, PostProcessWork, ResolvedJob } from '@onart/contracts';

/** The one part the fake engine names for any job: its loader class and its key (the engine port's `parts`). */
const PART: EnginePart = { key: 'fake:0000000000000001', role: 'diffusion', class: 'UNETLoader' };

/**
 * A model-parts reader over fakes: the fake adapter, an engine whose `parts` records the job it was asked about, and the
 * variants the test chooses. Returns the reader and the jobs it saw.
 */
const setup = (chosen: Record<string, string> = {}) => {
  const seen: unknown[] = [];
  const engine = makeFakeEngine('fake', { writeOutput: () => undefined });
  Object.assign(engine, {
    parts: (job: unknown) => {
      seen.push(job);
      return [PART];
    },
  });
  const parts = makeModelParts({
    adapters: makeAdapterRegistry([makeFakeAdapter(undefined, FAKE_SOURCES)]),
    engines: makeEngineRegistry([{ engine, version: 'fake 1', lock: 'lock.test', usesGpu: true }]),
    ids: makeSequentialIds(),
    seeds: makeScriptedSeeds(7, 8),
    chosenVariants: () => chosen,
  });
  return { parts, seen };
};

/** The files a job's payload records, as the engine would load them. */
const filesOf = (job: unknown): Record<string, unknown> =>
  (job as { payload?: { files?: Record<string, unknown> } } | undefined)?.payload?.files ?? {};

describe('makeModelParts: the parts of a model for a load', () => {
  it('loads the variants a job would: the chosen ones, else the manifest defaults', () => {
    const chosen = setup({ diffusion: 'bf16' });
    expect(chosen.parts('fake-model')).toEqual([PART]);
    expect(filesOf(chosen.seen[0])).toMatchObject({
      diffusion: { variant: 'bf16' },
      textEncoder: { variant: 'int8' },
    });

    const plain = setup();
    plain.parts('fake-model');
    expect(filesOf(plain.seen[0])).toMatchObject({ diffusion: { variant: 'int8' } });
  });

  it('answers NOT_FOUND for an unknown model, before any engine is asked', () => {
    const { parts, seen } = setup();
    let caught: unknown;
    try {
      parts('nope');
    } catch (error) {
      caught = error;
    }
    expect(caught).toMatchObject({ code: 'NOT_FOUND' });
    expect(seen).toEqual([]);
  });
});

describe('makeJobParts: the switch a part follows', () => {
  const resolved = {
    jobId: 'job_0000000001',
    model: 'fake-model',
    width: 64,
    height: 64,
    refs: [],
  } as unknown as ResolvedJob;
  const work = {
    kind: 'upscale-2048',
    baseName: 'a_2048',
    source: {
      ref: 'frm_0000000001',
      sha256: '1'.repeat(64),
      path: 'E:\\a.png',
      width: 32,
      height: 32,
    },
  } as unknown as PostProcessWork;

  it('puts a procedure’s parts on the helper switch and leaves a generation’s to their roles', () => {
    const engine = makeFakeEngine('fake', { writeOutput: () => undefined });
    Object.assign(engine, { parts: () => [PART] });
    const parts = makeJobParts({
      adapters: makeAdapterRegistry([makeFakeAdapter(undefined, FAKE_SOURCES)]),
      engines: makeEngineRegistry([
        { engine, version: 'fake 1', lock: 'lock.test', usesGpu: true },
      ]),
      ids: makeSequentialIds(),
      seeds: makeScriptedSeeds(7),
    });

    expect(parts(resolved, work)).toEqual([{ ...PART, loadType: PROCEDURE_LOAD_TYPE }]);
    expect(parts(resolved)).toEqual([PART]);
  });
});

describe('makeModelParts: a model with no mode free of images', () => {
  it('reads its parts from its first mode, with placeholder pictures', () => {
    const seen: unknown[] = [];
    const engine = makeFakeEngine('fake', { writeOutput: () => undefined });
    Object.assign(engine, {
      parts: (job: unknown) => {
        seen.push(job);
        return [PART];
      },
    });
    const fake = makeFakeAdapter(undefined, FAKE_SOURCES);
    const editOnly: ModelAdapter = {
      ...fake,
      manifest: { ...fake.manifest, modes: { edit: fake.manifest.modes.edit ?? {} } },
    };
    const parts = makeModelParts({
      adapters: makeAdapterRegistry([editOnly]),
      engines: makeEngineRegistry([
        { engine, version: 'fake 1', lock: 'lock.test', usesGpu: true },
      ]),
      ids: makeSequentialIds(),
      seeds: makeScriptedSeeds(7),
    });

    expect(parts('fake-model')).toEqual([PART]);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ payload: { mode: 'edit', refs: [{}] } });
  });
});
