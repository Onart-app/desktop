import { DIFFUSION_FIELDS } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeDiffusionHubWorld } from '../../testing/index.ts';
import { DIFFUSION_CORE_FIELDS, diffusionText } from './facets.ts';

import type { CatalogSpec } from '../../testing/index.ts';
import type { Facet } from '@onart/contracts';

const MODELS: CatalogSpec[] = [
  { id: 'zeta', maker: 'Alpha', params: '1.5B', rank: 2, commercial: 'yes' },
  {
    id: 'beta',
    maker: 'Beta Labs',
    params: '12B',
    rank: 1,
    commercial: 'no',
    activationMb: 14_000,
  },
  {
    id: 'gamma',
    maker: 'Alpha',
    params: '70B',
    rank: 3,
    commercial: 'outputs',
    activationMb: 60_000,
  },
  { id: 'delta', maker: 'Delta Co', rank: 4, commercial: 'yes' },
];

const counts = (facets: Facet[], field: string): [string, number][] =>
  (facets.find((facet) => facet.field === field)?.values ?? []).map((v) => [v.value, v.count]);

/** What a field declares besides its id and kind: the ids of its options and its default (nothing for a multi field). */
const shapeOf = (field: {
  id: string;
  kind: string;
  options?: readonly unknown[];
  default?: string;
}) => [field.id, field.kind, field.options, field.default] as const;
const optionIds = (options: readonly { id: string }[] | undefined) => options?.map((o) => o.id);

describe('DIFFUSION_CORE_FIELDS', () => {
  it('mirror the contract list: the same ids, kinds, options and defaults, in the same order', () => {
    const core = DIFFUSION_CORE_FIELDS.map((field) =>
      shapeOf({
        ...field,
        ...('options' in field ? { options: optionIds(field.options) ?? [] } : {}),
      }),
    );
    const declared = DIFFUSION_FIELDS.map((field) => shapeOf({ ...field }));
    expect(core).toEqual(declared.map((shape) => [...shape]));
  });
});

describe('diffusionText', () => {
  it('joins the name, id, maker and size the narrowing compares', () => {
    expect(diffusionText({ label: 'L', id: 'i', maker: 'M', params: '2B' } as never)).toBe(
      'L i M 2B',
    );
  });
});

describe('makeDiffusionFacets', () => {
  it('answers the four fields in order, each counted with every other field applied', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    const facets = await world.facets({});
    expect(facets.map((facet) => [facet.field, facet.kind])).toEqual([
      ['memory', 'single'],
      ['adult', 'single'],
      ['maker', 'multi'],
      ['license', 'multi'],
      ['size', 'multi'],
      ['provider', 'multi'],
    ]);
    // the memory default hides `gamma` (red): makers count over zeta, beta, delta
    expect(counts(facets, 'maker')).toEqual([
      ['Alpha', 1],
      ['Beta Labs', 1],
      ['Delta Co', 1],
    ]);
    expect(counts(facets, 'license')).toEqual([
      ['yes', 2],
      ['no', 1],
    ]);
    // equal counts sort by the value as text, not by class order: the popover orders a size list by `SIZE_CLASSES` itself
    expect(counts(facets, 'size')).toEqual([
      ['<16B', 1],
      ['<2.5B', 1],
    ]);
  });

  it('counts the memory options over the rows every other field lets through', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    expect(counts(await world.facets({}), 'memory')).toEqual([
      ['vram', 2],
      ['vram-ram', 3],
      ['all', 4],
    ]);
  });

  it('counts only the rows whose chosen set is whole on disk under `installed`', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    world.presence.have('zeta', 'diffusion', 'bf16');
    world.presence.have('zeta', 'textEncoder', 'only');
    world.presence.have('zeta', 'vae', 'only');
    world.presence.have('beta', 'vae', 'only');
    const facets = await world.facets({ installed: true });
    expect(counts(facets, 'maker')).toEqual([['Alpha', 1]]);
    expect(counts(facets, 'memory')).toEqual([
      ['vram', 1],
      ['vram-ram', 1],
      ['all', 1],
    ]);
  });

  it('keeps the other makers countable when one is chosen, and narrows the rest', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    const facets = await world.facets({ filters: { memory: 'all', maker: ['Alpha'] } });
    expect(counts(facets, 'maker')).toEqual([
      ['Alpha', 2],
      ['Beta Labs', 1],
      ['Delta Co', 1],
    ]);
    expect(counts(facets, 'license')).toEqual([
      ['outputs', 1],
      ['yes', 1],
    ]);
  });

  it('applies the narrowing text to every count', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    const facets = await world.facets({ filters: { memory: 'all' }, narrow: 'alpha' });
    expect(counts(facets, 'maker')).toEqual([['Alpha', 2]]);
  });

  it('keeps a chosen value at zero, so the user can unchoose it', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    const facets = await world.facets({ filters: { license: ['outputs'] } });
    // `gamma` is the only «outputs» model and the memory default hides it
    expect(counts(facets, 'license')).toEqual([
      ['yes', 2],
      ['no', 1],
      ['outputs', 0],
    ]);
  });

  it('answers one field, or the whole list of it', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    const one = await world.facets({ field: 'maker' });
    expect(one.map((facet) => facet.field)).toEqual(['maker']);
    const whole = await world.facets({ field: 'maker', all: true });
    expect(whole[0]?.more).toBe(0);
    await expect(world.facets({ all: true })).rejects.toThrow();
    expect(await world.facets({ field: 'nothing' })).toEqual([]);
  });

  it('leaves the memory facet out without a GPU reading, since it would filter nothing', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS, gpuMb: null });
    const facets = await world.facets({});
    expect(facets.map((facet) => facet.field)).toEqual([
      'adult',
      'maker',
      'license',
      'size',
      'provider',
    ]);
    expect(counts(facets, 'maker')).toEqual([
      ['Alpha', 2],
      ['Beta Labs', 1],
      ['Delta Co', 1],
    ]);
  });

  it('is empty-handed for an empty catalog', async () => {
    const world = makeDiffusionHubWorld();
    const facets = await world.facets({});
    expect(counts(facets, 'maker')).toEqual([]);
  });
});
