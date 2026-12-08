import { makeAdapterRegistry, makeEngineRegistry } from '@onart/core';
import { makeFakeEngine } from '@onart/core/testing';
import { describe, expect, it } from 'vitest';

import { makeTargets } from './memory-targets.ts';
import { qwenImage21Adapter } from './testing/qwen-adapter.ts';

import type { EngineEntry, MissingFiles } from '@onart/core';
import type { PartBuilders } from './memory-parts.ts';

const MODEL = qwenImage21Adapter.manifest.id;
const GONE = [{ role: 'diffusion', variant: 'int4_convrot', name: 'qwen.safetensors' }];

/** The parts the guards never read. */
const NO_PARTS: PartBuilders = {
  chosenOf: () => [],
  llmChosen: () => [],
  noteModel: () => undefined,
  modelOfKey: () => undefined,
  nameOfKey: () => undefined,
  postProcessParts: () => [],
};

/** The target reader over a ComfyUI entry as given, and the calls its files guard heard. */
const targetsOver = (
  comfy: Partial<EngineEntry>,
  missing: 'there' | 'gone',
  parts: PartBuilders = NO_PARTS,
) => {
  const asked: string[] = [];
  const missingFiles: MissingFiles = (model) => {
    asked.push(model);
    return Promise.resolve(missing === 'gone' ? GONE : []);
  };
  const entry: EngineEntry = {
    engine: makeFakeEngine('comfy', { writeOutput: () => undefined }),
    version: 'fake 1',
    lock: 'lock.none',
    usesGpu: true,
    ...comfy,
  };
  const targets = makeTargets({
    adapters: makeAdapterRegistry([qwenImage21Adapter]),
    setup: {
      registry: makeEngineRegistry([entry]),
      status: () => ({ kind: 'comfy', state: 'stopped', model: null }),
    },
    parts,
    missingFiles,
    chosenVariants: () => ({}),
    postKeys: () => [],
  });
  return { targets, asked };
};

const NOT_INSTALLED = {
  suspended: 'ComfyUI is not installed',
  suspendedReason: 'engine-missing',
} as const;

describe('the checks of a load before anything is queued', () => {
  it('refuses a model for its engine first, without looking at its files', async () => {
    const { targets, asked } = targetsOver(NOT_INSTALLED, 'gone');

    await expect(targets.guardModel(MODEL)).rejects.toMatchObject({
      code: 'ENGINE_UNAVAILABLE',
      details: { model: MODEL, reason: 'engine-missing' },
    });
    expect(asked).toEqual([]);
  });

  it('refuses a model whose chosen file is missing with the reason the submit gives', async () => {
    const { targets } = targetsOver({}, 'gone');

    await expect(targets.guardModel(MODEL)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'model-files', model: MODEL, files: GONE },
    });
  });

  it('refuses a procedure for its engine, then for its own file named by the kind', async () => {
    const out = targetsOver(NOT_INSTALLED, 'gone');
    await expect(out.targets.guardProcedure('upscale-2048', undefined)).rejects.toMatchObject({
      code: 'ENGINE_UNAVAILABLE',
      details: { postprocess: 'upscale-2048', reason: 'engine-missing' },
    });
    expect(out.asked).toEqual([]);

    const gone = targetsOver({}, 'gone');
    await expect(gone.targets.guardProcedure('upscale-2048', MODEL)).rejects.toMatchObject({
      code: 'CONFLICT',
      details: { reason: 'model-files', model: 'upscale-2048' },
    });
    expect(gone.asked).toEqual(['upscale-2048']);
  });

  it('lets a procedure through whose file is there, and does not look for one on an engine that loads no weights', async () => {
    const there = targetsOver({}, 'there');
    await there.targets.guardProcedure('cutout', undefined);
    expect(there.asked).toEqual(['cutout']);

    const stub = targetsOver({ usesGpu: false }, 'gone');
    await stub.targets.guardProcedure('cutout', undefined);
    expect(stub.asked).toEqual([]);
  });
});

describe('a load or an unload of one part of a model', () => {
  const chosen = (role: string, key: `${string}:${string}`) => ({
    spec: { key, role, class: 'Loader' },
    name: role,
    models: [MODEL],
    device: 'gpu' as const,
    sizeMb: null,
    sizeFrom: 'estimate' as const,
    auto: false,
  });
  const parts: PartBuilders = {
    ...NO_PARTS,
    chosenOf: () => [
      chosen('diffusion', 'diffusion:0000000000000001'),
      chosen('controlNet', 'controlNet:0000000000000002'),
    ],
  };

  it('names the keys of the role asked, whatever word the engine brought it under', () => {
    const { targets } = targetsOver({}, 'there', parts);
    const reading = { parts: [] } as unknown as Parameters<typeof targets.keysOf>[1];
    expect(targets.keysOf({ model: MODEL, role: 'controlNet' }, reading, true)).toEqual([
      'controlNet:0000000000000002',
    ]);
  });

  it('refuses a role the model has no part of, naming the roles it has', () => {
    const { targets } = targetsOver({}, 'there', parts);
    const reading = { parts: [] } as unknown as Parameters<typeof targets.keysOf>[1];
    expect(() => targets.keysOf({ model: MODEL, role: 'cutout' }, reading, true)).toThrow(
      expect.objectContaining({
        code: 'INVALID_INPUT',
        details: expect.objectContaining({
          reason: 'no-such-role',
          roles: ['diffusion', 'controlNet'],
        }) as unknown,
      }) as Error,
    );
  });
});
