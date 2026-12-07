import { describe, expect, it } from 'vitest';

import {
  FITTING_HEADER,
  HUB_BASE,
  HUB_MODEL,
  OTHER_HEADER,
  makeHubWorld,
} from '../../testing/index.ts';

import type { Facet } from '@onart/contracts';

const counts = (facets: Facet[], field: string): [string, number][] =>
  (facets.find((facet) => facet.field === field)?.values ?? []).map((v) => [v.value, v.count]);

describe('loras.hubFacets', () => {
  it('counts each field under every other field, in the contract order, without a base facet for one base', async () => {
    const world = makeHubWorld();
    world.seed({ id: 'ann/one', listed: { license: 'mit' } });
    world.seed({ id: 'ann/two', listed: { license: 'mit', tags: ['lora', 'nsfw'] } });
    world.seed({ id: 'bob/three', listed: { license: 'apache-2.0' } });

    const facets = await world.facets({ model: HUB_MODEL, filters: { adult: 'hide' } });

    expect(facets.map((facet) => facet.field)).toEqual([
      'adult',
      'compat',
      'author',
      'license',
      'triggers',
      'origin',
      'provider',
    ]);
    // the 18+ choice does not count itself out: its options count every repo the OTHER fields let through
    expect(counts(facets, 'adult')).toEqual([
      ['hide', 2],
      ['show', 3],
      ['only', 1],
    ]);
    // the author and the licence facets follow the 18+ choice
    expect(counts(facets, 'author')).toEqual([
      ['ann', 1],
      ['bob', 1],
    ]);
    expect(counts(facets, 'license')).toEqual([
      ['apache-2.0', 1],
      ['mit', 1],
    ]);
  });

  it('offers the base facet from two bases and counts the base a repo was listed under', async () => {
    const world = makeHubWorld({ extraBases: ['fake/base-b'] });
    world.seed({ id: 'ann/one' });
    world.seed({ id: 'bob/two', base: 'fake/base-b' });
    world.seed({ id: 'bob/three', base: 'fake/base-b' });

    const facets = await world.facets({ model: HUB_MODEL });

    expect(counts(facets, 'base')).toEqual([
      ['fake/base-b', 2],
      [HUB_BASE, 1],
    ]);
    const onlyB = await world.list({ model: HUB_MODEL, filters: { base: ['fake/base-b'] } });
    expect(onlyB.items.map((item) => item.repo).toSorted()).toEqual(['bob/three', 'bob/two']);
  });

  it('counts the repos whose card names trigger words, and answers one field alone', async () => {
    const world = makeHubWorld();
    world.seed({
      id: 'ann/other',
      files: [{ path: 'a.safetensors', header: OTHER_HEADER }],
    });
    world.seed({
      id: 'ann/fits',
      files: [{ path: 'a.safetensors', header: FITTING_HEADER }],
      listed: { instancePrompt: 'inkwash style' },
    });
    await world.list({ model: HUB_MODEL });
    for (const id of ['ann/other', 'ann/fits']) {
      const repo = world.client.content.repos[id];
      if (repo === undefined) {
        throw new Error(`no repo ${id}`);
      }
      await world.cache.putRepo(id, { at: world.clock.now().getTime(), data: { repo } });
    }
    world.listChanged();

    const facets = await world.facets({ model: HUB_MODEL });
    expect(counts(facets, 'triggers')).toEqual([
      ['any', 2],
      ['has', 1],
    ]);
    const asked = await world.facets({ model: HUB_MODEL, field: 'author', all: true });
    expect(asked.map((facet) => facet.field)).toEqual(['author']);
  });

  it('refuses an unknown model and an `all` with no field', async () => {
    const world = makeHubWorld();
    await expect(world.facets({ model: 'nope' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(world.facets({ model: HUB_MODEL, all: true })).rejects.toThrow();
  });
});
