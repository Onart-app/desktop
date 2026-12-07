import { describe, expect, it } from 'vitest';

import { fakeSha, makeLlmHubWorld } from '../../testing/index.ts';

import type { Facet } from '@onart/contracts';

const GB = 1_000_000_000;

type World = ReturnType<typeof makeLlmHubWorld>;

/** A filled world: Qwen (vision) and Gemma by unsloth, a Mistral-based repo by bartowski, a 40 GB repo that fits nowhere. */
async function filled(): Promise<World> {
  const world = makeLlmHubWorld({ autoFill: true, gpuMb: 4096, ramMb: 8192 });
  const quants = [
    { path: 'M-Q8_0.gguf', bytes: 2 * GB },
    { path: 'M-Q4_K_M.gguf', bytes: 1 * GB },
  ];
  world.seed({
    id: 'unsloth/Qwen3.5-4B-GGUF',
    files: [...quants, { path: 'mmproj-F16.gguf', bytes: 0.2 * GB }],
    listed: { license: 'apache-2.0', baseModel: 'Qwen/Qwen3.5-4B' },
  });
  world.seed({
    id: 'unsloth/gemma-4-E4B-it-GGUF',
    files: quants.slice(0, 1),
    listed: { license: 'gemma', gguf: { architecture: 'gemma3' }, baseModel: 'google/gemma-4' },
  });
  world.seed({
    id: 'bartowski/spicy-GGUF',
    files: quants.slice(1),
    listed: {
      tags: ['gguf', 'nsfw'],
      gguf: { architecture: 'llama' },
      baseModel: 'mistralai/Spicy',
    },
  });
  world.seed({ id: 'unsloth/huge', files: [{ path: 'H-Q4_K_M.gguf', bytes: 40 * GB }] });
  await world.list({});
  await world.filler.settled();
  // the last reads are announced by the throttle's timer
  world.advance(2_000);
  return world;
}

const ids = async (world: World, extra: object = {}): Promise<string[]> =>
  (await world.list(extra)).items.map((item) => item.repo).toSorted();

const counts = (facets: Facet[], field: string): [string, number][] =>
  (facets.find((facet) => facet.field === field)?.values ?? []).map((v) => [v.value, v.count]);

describe('llm.hubList filters', () => {
  it('starts with «Підтримуються» on, and lists everything on request', async () => {
    const world = await filled();
    expect(await ids(world)).toEqual([
      'bartowski/spicy-GGUF',
      'unsloth/Qwen3.5-4B-GGUF',
      'unsloth/gemma-4-E4B-it-GGUF',
    ]);
    expect(await ids(world, { filters: { memory: 'all' } })).toHaveLength(4);
  });

  it('keeps the repos of a chosen maker, family, quant or vision, each by what the row and its files say', async () => {
    const world = await filled();
    expect(await ids(world, { filters: { maker: ['Google'] } })).toEqual([
      'unsloth/gemma-4-E4B-it-GGUF',
    ]);
    expect(await ids(world, { filters: { maker: ['Mistral AI'] } })).toEqual([
      'bartowski/spicy-GGUF',
    ]);
    expect(await ids(world, { filters: { quant: ['Q8_0'] } })).toEqual([
      'unsloth/Qwen3.5-4B-GGUF',
      'unsloth/gemma-4-E4B-it-GGUF',
    ]);
    expect(await ids(world, { filters: { vision: 'yes' } })).toEqual(['unsloth/Qwen3.5-4B-GGUF']);
  });

  it('keeps only the repos with a file on this PC under `installed`, and leaves the other filters in force', async () => {
    const world = await filled();
    const q8 = world.file('unsloth/Qwen3.5-4B-GGUF', 'M-Q8_0.gguf');
    world.installed.files = [
      { id: 'hf/q.gguf', bytes: q8.bytes, sha256: q8.sha256 },
      { id: 'hf/h.gguf', bytes: 1, sha256: fakeSha('spicy'), repo: 'bartowski/spicy-GGUF' },
    ];
    expect(await ids(world, { installed: true })).toEqual([
      'bartowski/spicy-GGUF',
      'unsloth/Qwen3.5-4B-GGUF',
    ]);
    expect(await ids(world, { installed: true, filters: { vision: 'yes' } })).toEqual([
      'unsloth/Qwen3.5-4B-GGUF',
    ]);
  });
});

describe('llm.hubFacets', () => {
  it('counts each field in the contract order, under every other field and the installed choice', async () => {
    const world = await filled();
    const facets = await world.facets({});
    expect(facets.map((facet) => facet.field)).toEqual([
      'memory',
      'maker',
      'family',
      'author',
      'quant',
      'size',
      'context',
      'vision',
      'license',
      'provider',
    ]);
    // the 40 GB repo fits nowhere: it is counted by «Усі» only
    const memory = counts(facets, 'memory');
    expect(memory.map(([id]) => id)).toEqual(['vram', 'vram-ram', 'all']);
    expect(memory.slice(1)).toEqual([
      ['vram-ram', 3],
      ['all', 4],
    ]);
    expect(counts(facets, 'family')).toEqual([['Qwen', 3]]);
    expect(counts(facets, 'maker')).toEqual([
      ['Google', 1],
      ['Mistral AI', 1],
      ['Qwen', 1],
    ]);
    expect(counts(await world.facets({ installed: true }), 'author')).toEqual([]);
  });

  it('answers one field whole, and leaves the memory facet out without a GPU reading', async () => {
    const world = await filled();
    const one = await world.facets({ field: 'author', all: true });
    expect(one.map((facet) => facet.field)).toEqual(['author']);
    expect(counts(one, 'author')).toEqual([
      ['unsloth', 2],
      ['bartowski', 1],
    ]);

    const blind = makeLlmHubWorld({ gpuMb: 0 });
    blind.seed({ id: 'unsloth/a' });
    await blind.list({});
    expect((await blind.facets({})).map((facet) => facet.field)).not.toContain('memory');
  });

  it('counts a wide search apart from the catalog', async () => {
    const world = makeLlmHubWorld();
    world.seed({
      id: 'stranger/found-GGUF',
      files: [{ path: 'M-Q4_K_M.gguf' }],
      via: 'search:found',
    });
    expect(counts(await world.facets({ search: 'found' }), 'author')).toEqual([['stranger', 1]]);
    expect(counts(await world.facets({}), 'author')).toEqual([]);
  });
});
