import { COMFY_TEMPLATES_VERSION, ManifestSchema } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { makeDiffusionHubWorld } from '../../testing/index.ts';

import type { CatalogSpec } from '../../testing/index.ts';

/**
 * Four models on a 12 GB GPU and 64 GB RAM (B = 10752 MiB, B + R = 43520): `zeta` green, `beta` yellow, `gamma` red,
 * `delta` green with no parameter count and no date.
 */
const MODELS: CatalogSpec[] = [
  {
    id: 'zeta',
    label: 'Zeta',
    maker: 'Alpha',
    params: '1.5B',
    rank: 2,
    date: '2026-06-01',
    commercial: 'yes',
    licenseUrl: 'https://example.test/zeta-licence',
  },
  {
    id: 'beta',
    label: 'Beta',
    maker: 'Beta Labs',
    params: '12B',
    rank: 1,
    date: '2026-09-01',
    commercial: 'no',
    activationMb: 14_000,
  },
  {
    id: 'gamma',
    label: 'Gamma',
    maker: 'Alpha',
    params: '70B',
    rank: 3,
    date: '2026-08-01',
    commercial: 'outputs',
    activationMb: 60_000,
  },
  { id: 'delta', label: 'Delta', maker: 'Delta Co', rank: 4, commercial: 'unknown' },
];

const ids = async (
  world: ReturnType<typeof makeDiffusionHubWorld>,
  input = {},
): Promise<string[]> => (await world.catalog(input)).items.map((item) => item.id);

describe('makeDiffusionCatalog', () => {
  it('lists the catalog models by rank, hiding what fits neither the GPU nor the RAM (the memory select reads VRAM + RAM)', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    const page = await world.catalog({});
    expect(page.items.map((item) => [item.id, item.fit])).toEqual([
      ['beta', 'partial'],
      ['zeta', 'full'],
      ['delta', 'full'],
    ]);
    expect(page).toMatchObject({
      total: 3,
      hidden: 1,
      next: null,
      gpu: { totalMb: 12_288 },
      ramMb: 65_536,
      templates: { version: COMFY_TEMPLATES_VERSION },
    });
  });

  it('answers the memory select: only VRAM, VRAM and RAM, all', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    expect(await ids(world, { filters: { memory: 'vram' } })).toEqual(['zeta', 'delta']);
    expect(await ids(world, { filters: { memory: 'vram-ram' } })).toEqual([
      'beta',
      'zeta',
      'delta',
    ]);
    expect(await ids(world, { filters: { memory: 'all' } })).toEqual([
      'beta',
      'zeta',
      'gamma',
      'delta',
    ]);
  });

  it('orders by `new`: the newest date first, a model with no date last', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    expect(await ids(world, { sort: 'new', filters: { memory: 'all' } })).toEqual([
      'beta',
      'gamma',
      'zeta',
      'delta',
    ]);
  });

  it('orders by `recommended`: what fits the GPU, then what fits with RAM, then what does not, each by rank', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    expect(await ids(world, { sort: 'recommended', filters: { memory: 'all' } })).toEqual([
      'zeta',
      'delta',
      'beta',
      'gamma',
    ]);
  });

  it('marks the first row in rank that fits the GPU as suggested, and sends the licence link', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    const page = await world.catalog({});

    expect(page.items.flatMap((item) => (item.suggested === true ? [item.id] : []))).toEqual([
      'zeta',
    ]);
    expect(page.items.find((item) => item.id === 'zeta')?.license).toMatchObject({
      url: 'https://example.test/zeta-licence',
    });
  });

  it('suggests the catalog starter where it runs here, even with the RAM spilling, else the first full fit', async () => {
    const suggested = async (models: CatalogSpec[]): Promise<string[]> =>
      (await makeDiffusionHubWorld({ models }).catalog({})).items.flatMap((item) =>
        item.suggested === true ? [item.id] : [],
      );

    // `beta` fits only with the RAM (partial); it is the starter, so it is the pick over the full fit `zeta`
    expect(
      await suggested(MODELS.map((m) => (m.id === 'beta' ? { ...m, starter: true } : m))),
    ).toEqual(['beta']);
    // the starter `gamma` fits nowhere (it is hidden): the first full fit by rank stays the pick
    expect(
      await suggested(MODELS.map((m) => (m.id === 'gamma' ? { ...m, starter: true } : m))),
    ).toEqual(['zeta']);
  });

  it('filters by maker, licence and size (OR inside a field, AND across)', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    const all = { memory: 'all' };
    expect(await ids(world, { filters: { ...all, maker: ['Alpha'] } })).toEqual(['zeta', 'gamma']);
    expect(await ids(world, { filters: { ...all, maker: ['Alpha', 'Delta Co'] } })).toEqual([
      'zeta',
      'gamma',
      'delta',
    ]);
    expect(await ids(world, { filters: { ...all, license: ['no', 'outputs'] } })).toEqual([
      'beta',
      'gamma',
    ]);
    expect(await ids(world, { filters: { ...all, size: ['<2.5B', '40B+'] } })).toEqual([
      'zeta',
      'gamma',
    ]);
    expect(await ids(world, { filters: { ...all, maker: ['Alpha'], size: ['40B+'] } })).toEqual([
      'gamma',
    ]);
  });

  it('leaves a model with no parameter count out of any size filter', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    expect(
      await ids(world, {
        filters: { memory: 'all', size: ['<2.5B', '<5B', '<10B', '<16B', '<40B', '40B+'] },
      }),
    ).toEqual(['beta', 'zeta', 'gamma']);
  });

  it('narrows by a text the name, id, maker or size holds, case and accents folded', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    expect(await ids(world, { narrow: 'BETA' })).toEqual(['beta']);
    expect(await ids(world, { narrow: 'delta co' })).toEqual(['delta']);
    expect(await ids(world, { narrow: '12b' })).toEqual(['beta']);
    expect(await ids(world, { narrow: 'nothing like this' })).toEqual([]);
  });

  it('cuts pages with a cursor, `total` over all pages and a null `next` at the end', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    const input = { filters: { memory: 'all' }, limit: 3 };
    const first = await world.catalog(input);
    expect(first.items.map((item) => item.id)).toEqual(['beta', 'zeta', 'gamma']);
    expect(first).toMatchObject({ total: 4, next: 3 });
    const second = await world.catalog({ ...input, cursor: first.next ?? 0 });
    expect(second.items.map((item) => item.id)).toEqual(['delta']);
    expect(second).toMatchObject({ total: 4, next: null });
  });

  it('refuses a filter on a field the catalog lacks, so a typo fails at the edge', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    await expect(world.catalog({ filters: { quant: ['Q4'] } })).rejects.toThrow();
  });

  it('judges nothing without a GPU reading: every fit is unknown, no row is hidden', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS, gpuMb: null });
    const page = await world.catalog({});
    expect(page.gpu).toBeNull();
    expect(page.ramMb).toBe(65_536);
    expect(page.items.map((item) => [item.id, item.fit])).toEqual([
      ['beta', 'unknown'],
      ['zeta', 'unknown'],
      ['gamma', 'unknown'],
      ['delta', 'unknown'],
    ]);
    expect(page.items[0]?.needMb).toBeGreaterThan(0);
  });

  it('keeps the last good GPU total when one reading comes back empty', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    expect((await world.catalog({})).gpu).toEqual({ totalMb: 12_288 });
    world.gpu.reading = null;
    const page = await world.catalog({});
    expect(page.gpu).toEqual({ totalMb: 12_288 });
    expect(page.items.map((item) => item.fit)).toEqual(['partial', 'full', 'full']);
  });

  it('follows a GPU that changes: a new good reading replaces the old', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    await world.catalog({});
    world.gpu.reading = { name: 'small', totalMb: 8192, freeMb: 5000, foreign: [] };
    const page = await world.catalog({ filters: { memory: 'all' } });
    expect(page.gpu).toEqual({ totalMb: 8192 });
    expect(page.items.find((item) => item.id === 'zeta')?.fit).toBe('full');
    expect(page.items.find((item) => item.id === 'beta')?.fit).toBe('partial');
  });

  it('reads RAM as unknown when the OS gives none, so a model that misses the GPU has no spill room', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS, ramMb: null });
    const page = await world.catalog({ filters: { memory: 'all' } });
    expect(page.ramMb).toBeNull();
    expect(page.items.find((item) => item.id === 'beta')?.fit).toBe('none');
  });

  it('says how much of each model is here, from the presence of the chosen files', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    world.presence.have('zeta', 'diffusion', 'bf16');
    world.presence.have('zeta', 'textEncoder', 'only');
    world.presence.have('zeta', 'vae', 'only');
    world.presence.have('beta', 'vae', 'only');
    world.presence.queue('delta', 'diffusion', 'bf16');
    const page = await world.catalog({});
    expect(page.items.map((item) => [item.id, item.installed])).toEqual([
      ['beta', 'partial'],
      ['zeta', 'complete'],
      ['delta', 'downloading'],
    ]);
    expect(page.items.find((item) => item.id === 'zeta')?.missingBytes).toBe(0);
  });

  it('keeps only the rows whose chosen set is whole on disk under `installed`: a partial or queued one stays out', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    world.presence.have('zeta', 'diffusion', 'bf16');
    world.presence.have('zeta', 'textEncoder', 'only');
    world.presence.have('zeta', 'vae', 'only');
    world.presence.have('beta', 'vae', 'only');
    world.presence.queue('delta', 'diffusion', 'bf16');
    expect(await ids(world, { installed: true })).toEqual(['zeta']);
    expect(await ids(world, { installed: true, filters: { memory: 'vram' } })).toEqual(['zeta']);
    expect((await world.catalog({ installed: true })).total).toBe(1);
    expect(await ids(world, { installed: false })).toEqual(['beta', 'zeta', 'delta']);
  });

  it('follows the files the user chose: a smaller variant is a smaller row', async () => {
    const world = makeDiffusionHubWorld({
      models: [
        {
          id: 'two',
          variants: [
            { id: 'bf16', mib: 20_000 },
            { id: 'fp8', mib: 5000 },
          ],
        },
      ],
    });
    // on a 12 GB card the BF16 default is not green, so the fit pick takes FP8
    const [picked] = (await world.catalog({})).items;
    expect(picked?.bytes).toBe((5000 + 1024 + 256) * 1024 * 1024);
    world.explicit.two = { diffusion: 'bf16' };
    const [chosen] = (await world.catalog({ filters: { memory: 'all' } })).items;
    expect(chosen?.bytes).toBe((20_000 + 1024 + 256) * 1024 * 1024);
    expect(chosen?.fit).toBe('partial');
  });

  it('gives a row its committed thumbnail when one is registered', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    world.committed.zeta = `/hub/images/${'a'.repeat(32)}`;
    const page = await world.catalog({});
    expect(page.items.find((item) => item.id === 'zeta')?.thumb).toBe(
      `/hub/images/${'a'.repeat(32)}`,
    );
    expect(page.items.find((item) => item.id === 'beta')).not.toHaveProperty('thumb');
  });

  it('lists a hand adapter that carries a catalog block, and no model without one', async () => {
    const plain = ManifestSchema.parse({
      id: 'plain',
      version: '1.0.0',
      label: 'Plain',
      engine: 'comfy',
      license: { name: 'x', commercial: 'yes' },
      modes: { t2i: {} },
      features: { negative: false, transparent: false, seed: true },
      defaults: { steps: 8, cfg: 1 },
      profiles: {
        sketch: { longSide: 512 },
        standard: { longSide: 1024 },
        detail: { longSide: 1536 },
      },
    });
    const world = makeDiffusionHubWorld({
      models: [{ id: 'hand', source: 'adapter' }],
      others: [plain],
    });
    expect((await world.catalog({})).items.map((item) => [item.id, item.source])).toEqual([
      ['hand', 'adapter'],
    ]);
  });

  it('is local data: it never calls Hugging Face', async () => {
    const world = makeDiffusionHubWorld({ models: MODELS });
    await world.catalog({});
    await world.facets({});
    expect(world.client.calls).toEqual([]);
  });
});

describe('the templates that did not build', () => {
  it('are listed after the built models with their reason and no files, and never twice under a built id', async () => {
    const world = makeDiffusionHubWorld({
      models: MODELS,
      unbuilt: [
        { id: 'future-model', title: 'Future Model', reason: 'needs-engine-update' },
        { id: 'zeta', title: 'Zeta again', reason: 'duplicate id' },
      ],
    });
    const page = await world.catalog({ filters: { memory: 'all' } });
    expect(page.items.map((item) => item.id)).toEqual([
      'beta',
      'zeta',
      'gamma',
      'delta',
      'future-model',
    ]);
    expect(page.items.at(-1)).toMatchObject({
      unbuilt: 'needs-engine-update',
      bytes: 0,
      installed: 'none',
      fit: 'unknown',
    });
    expect(page.total).toBe(4);
  });

  it('stay below every built model in the newest order, however new the template is', async () => {
    const world = makeDiffusionHubWorld({
      models: MODELS,
      unbuilt: [
        {
          id: 'future-model',
          title: 'Future Model',
          reason: 'needs-engine-update',
          date: '2999-01-01',
        },
      ],
    });
    const page = await world.catalog({ filters: { memory: 'all' }, sort: 'new' });
    expect(page.items.at(-1)?.id).toBe('future-model');
  });

  it('stay below every built model in the recommended order, whatever the built one fits', async () => {
    const world = makeDiffusionHubWorld({
      models: MODELS,
      unbuilt: [{ id: 'future-model', title: 'Future Model', reason: 'needs-engine-update' }],
    });
    const page = await world.catalog({ filters: { memory: 'all' }, sort: 'recommended' });
    expect(page.items.at(-1)?.id).toBe('future-model');
  });
});
