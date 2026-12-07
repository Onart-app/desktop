import { ManifestSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeFakeAdapter } from '../testing/index.ts';
import { makeAdapterRegistry } from './adapter-registry.ts';
import { makeListModels } from './list-models.ts';

import type { ResolvedJob } from '@onart/contracts';

/** A model with modes of its own, to differ from the fake one. */
const own = () =>
  ManifestSchema.parse({
    id: 'bare',
    version: '1.0.0',
    label: 'Bare model',
    engine: 'bare',
    license: { name: 'test', commercial: 'yes' },
    modes: { pattern: {}, mix: { label: 'Mix', refs: { min: 2, max: 4 } } },
    features: { negative: false, transparent: false, seed: true },
    defaults: { steps: 8, cfg: 3 },
    profiles: {
      sketch: { longSide: 256 },
      standard: { longSide: 512 },
      detail: { longSide: 1024 },
    },
  });

describe('makeListModels', () => {
  it('lists every registered adapter in registry order from its manifest alone', () => {
    const fake = makeFakeAdapter();
    const other = { manifest: own(), buildJob: (job: ResolvedJob) => fake.buildJob(job) };
    const list = makeListModels({ adapters: makeAdapterRegistry([other, fake]) });

    expect(list().map((model) => model.id)).toEqual(['bare', 'fake-model']);
    expect(list()[0]?.modes.map((mode) => mode.name)).not.toEqual(
      list()[1]?.modes.map((mode) => mode.name),
    );
    expect(makeListModels({ adapters: makeAdapterRegistry([]) })()).toEqual([]);
  });

  it('lists the ranked models first by catalog rank, the rest after them in registry order', () => {
    const fake = makeFakeAdapter();
    const withRank = (id: string, rank?: number) => ({
      ...fake,
      manifest: {
        ...fake.manifest,
        id,
        ...(rank === undefined
          ? {}
          : {
              catalog: {
                source: 'template' as const,
                maker: 'maker',
                description: 'text',
                defaultsSource: 'template' as const,
                rank,
              },
            }),
      },
    });
    const adapters = makeAdapterRegistry([
      withRank('plain'),
      withRank('second', 20),
      withRank('first', 0),
    ]);
    expect(makeListModels({ adapters })().map((model) => model.id)).toEqual([
      'first',
      'second',
      'plain',
    ]);
  });

  it("marks the user's latest job's model as the default, else the first model that is not the stub", () => {
    const fake = makeFakeAdapter();
    const stub = { ...fake, manifest: { ...fake.manifest, id: 'stub', engine: 'stub' } };
    const bare = { manifest: own(), buildJob: (job: ResolvedJob) => fake.buildJob(job) };
    const adapters = makeAdapterRegistry([stub, bare, fake]);
    const marked = (latest?: string) =>
      makeListModels({
        adapters,
        latestUserModel: () => latest,
        isTestModel: (model) => model.id === 'stub',
      })()
        .filter((model) => model.default === true)
        .map((model) => model.id);

    expect(marked()).toEqual(['bare']);
    expect(marked('fake-model')).toEqual(['fake-model']);
    expect(marked('gone')).toEqual(['bare']);
    expect(makeListModels({ adapters: makeAdapterRegistry([stub]) })()[0]?.default).toBe(true);
  });
});
