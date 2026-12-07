import { engineSamplingOf, ManifestSchema, validateRequest } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeFakeAdapter } from '../testing/index.ts';
import { makeAdapterRegistry } from './adapter-registry.ts';
import { makeListModels } from './list-models.ts';

import type { Manifest } from '@onart/contracts';

/** An engine's node list cut to the two combos. */
const NODE_LIST = engineSamplingOf({
  specs: {
    KSampler: {
      input: {
        required: {
          sampler_name: [['euler', 'heun', 'lcm', 'ddim']],
          scheduler: [['simple', 'karras', 'beta']],
        },
      },
      output: [],
    },
  },
});

/** The fake model, which suits `heun` first and `euler` after it, `simple` alone. */
const suiting = (): Manifest => {
  const { manifest } = makeFakeAdapter();
  return ManifestSchema.parse({
    ...manifest,
    defaults: { ...manifest.defaults, sampler: 'heun', scheduler: 'simple' },
    advanced: {
      steps: [1, 40],
      cfg: [1, 8, 0.25],
      sampler: ['heun', 'euler'],
      scheduler: ['simple'],
    },
  });
};

const must = <T>(value: T | undefined): T => {
  if (value === undefined) {
    throw new Error('missing');
  }
  return value;
};

const registryOver = (engineKind: string) => {
  const fake = makeFakeAdapter();
  const manifest = { ...suiting(), engine: engineKind };
  return makeAdapterRegistry([{ ...fake, manifest }], (engine) =>
    engine === 'comfy' ? NODE_LIST : undefined,
  );
};

describe('models.list over an engine that offers its own names', () => {
  it('lists the model’s pick first, what else suits it, then every other name of the engine, and says which suit', () => {
    const [model] = makeListModels({ adapters: registryOver('comfy') })();

    expect(model?.samplers).toEqual(['heun', 'euler', 'lcm', 'ddim']);
    expect(model?.schedulers).toEqual(['simple', 'karras', 'beta']);
    expect(model?.suited).toEqual({ samplers: ['heun', 'euler'], schedulers: ['simple'] });
  });

  it('accepts a request that names an engine name the model does not list itself', () => {
    const { manifest } = must(registryOver('comfy').list()[0]);
    const request = {
      projectId: 'prj_0000000001' as const,
      threadId: 'thr_0000000001' as const,
      model: manifest.id,
      mode: 't2i',
      prompt: 'x',
    };

    expect(
      validateRequest({ ...request, advanced: { sampler: 'lcm', scheduler: 'beta' } }, manifest),
    ).toEqual([]);
    expect(validateRequest({ ...request, advanced: { sampler: 'nope' } }, manifest)).toHaveLength(
      1,
    );
  });

  it('keeps the model’s own list where the engine has no names', () => {
    const [model] = makeListModels({ adapters: registryOver('other') })();

    expect(model?.samplers).toEqual(['heun', 'euler']);
    expect(model?.suited).toBeUndefined();
  });
});
