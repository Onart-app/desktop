import { describe, expect, it } from 'vitest';

import { startCatalog, useDiffusionWorld } from './testing/diffusion-world.ts';
import { diffusionFileName } from './testing/world/diffusion-entries.ts';
import { encoder, whole } from './testing/world/local-scene.ts';
import { safetensorsBytes } from './testing/safetensors.ts';

import { refusalOf } from './testing/refusal.ts';
import { waitFor } from '@onart/contracts/testing';

import type { Catalog } from './testing/diffusion-world.ts';
import type { FakeRepo } from './testing/fake-hf.ts';

// «Дифузія» over the default shape of a studio: the five made-up models, a 12 GB GPU and 64 GB of RAM unless a test says otherwise
// Their tiers at that size: Aurora 4001 MiB green, Borealis FP8 10751 green (BF16 10754 yellow), Cirrus 20001
// yellow, Dusk 50001 red, Ember 6001 green with a restricted licence.

useDiffusionWorld();

const GB12 = 12_288;

const catalogOf = async (
  studio: Catalog,
  input: Parameters<Catalog['client']['models']['catalog']>[0] = {},
) => studio.client.models.catalog({ filters: { memory: 'all' }, ...input });

const rowsOf = async (studio: Catalog) =>
  Object.fromEntries(
    (await catalogOf(studio)).items
      .filter((item) => item.id.startsWith('world-'))
      .map((item) => [item.id, item]),
  );

// What the catalog decides (the fit, the pages, the filters, the facets) is core's: packages/core/src/diffusion-hub/**.test.ts.
describe('models.catalog over the studio', () => {
  it('marks each model by how its chosen files fit the GPU the studio reads, with the RAM and the facets', async () => {
    const studio = await startCatalog({ gpuMb: GB12 });
    const page = await catalogOf(studio);
    expect(page.gpu).toEqual({ totalMb: GB12 });
    expect(page.ramMb).toBe(65_536);
    const rows = await rowsOf(studio);
    expect(Object.values(rows).map((row) => [row.id, row.fit, row.installed, row.needMb])).toEqual([
      ['world-aurora', 'full', 'none', 4001],
      ['world-borealis', 'full', 'none', 10_751],
      ['world-cirrus', 'partial', 'none', 20_001],
      ['world-dusk', 'none', 'none', 50_001],
      ['world-ember', 'full', 'none', 6001],
    ]);
    expect(rows['world-ember']?.license.commercial).toBe('restricted');
    expect(rows['world-aurora']?.thumb).toMatch(/^\/hub\/images\/[0-9a-f]{32}$/);
    expect(page.next).toBeNull();
    const facets = await studio.client.models.catalogFacets({});
    expect(facets.map((facet) => facet.field)).toEqual([
      'memory',
      'adult',
      'maker',
      'license',
      'size',
      'provider',
    ]);
  });
});

/** The diffusion variants of Borealis the listing marks as chosen. */
const chosenBorealis = async (studio: Catalog) => {
  const [target] = await studio.client.models.files({ models: ['world-borealis'] });
  return target?.files
    .filter((file) => file.role === 'diffusion' && file.variant?.chosen)
    .map((file) => file.variant?.id);
};

describe('the chosen files', () => {
  it('loads the FP8 of a model whose BF16 does not fit, an explicit choice wins, a failed reading flips nothing', async () => {
    const studio = await startCatalog({ gpuMb: GB12 });
    const chosen = () => chosenBorealis(studio);
    expect(await chosen()).toEqual(['fp8']);
    // the row judges the set it would load: green with the FP8
    expect((await rowsOf(studio))['world-borealis']?.fit).toBe('full');
    studio.gpu.totalMb = null;
    expect(await chosen()).toEqual(['fp8']);
    await studio.client.settings.set({
      models: { variants: { 'world-borealis': { diffusion: 'bf16' } } },
    });
    expect(await chosen()).toEqual(['bf16']);
    // the BF16 is yellow, and the row follows the choice
    expect((await rowsOf(studio))['world-borealis']?.fit).toBe('partial');
    const fits = (await studio.client.models.files({ models: ['world-borealis'] }))[0]?.files
      .filter((file) => file.role === 'diffusion')
      .map((file) => [file.variant?.id, file.variant?.fit]);
    expect(fits).toEqual([
      ['bf16', 'partial'],
      ['fp8', 'full'],
    ]);

    // the BF16 is the manifest's default, stored all the same (for a catalog model it is a choice); null gives the role back to the GPU fit
    const cleared = await studio.client.settings.set({
      models: { variants: { 'world-borealis': { diffusion: null } } },
    });
    expect(cleared.models.variants).toEqual({});
    expect(await chosen()).toEqual(['fp8']);
  });

  it('keeps the variant that is installed when the fitted one is not, renewed by the model folder, a download and a delete', async () => {
    const studio = await startCatalog({ gpuMb: GB12 });
    const { client } = studio;
    const bf16 = diffusionFileName('world-borealis', 'bf16');
    const ref = { target: 'world-borealis', role: 'diffusion', variant: 'bf16' };
    const inFolder = async (variant: string | undefined) => {
      await waitFor(
        async () => (await chosenBorealis(studio))?.[0] === variant,
        'the chosen variant to follow the files',
      );
      expect(await chosenBorealis(studio)).toEqual([variant]);
    };
    expect(await chosenBorealis(studio)).toEqual(['fp8']);

    // the BF16 lies in a folder the studio does not look in yet: nothing moves
    studio.put(bf16);
    expect(await chosenBorealis(studio)).toEqual(['fp8']);
    // the folder becomes the model folder: the one installed variant is kept in place of the fitted one that is not here
    await client.settings.set({ paths: { models: studio.root } });
    await inFolder('bf16');

    // deleted: the pick is the fitted one again; downloaded: the installed one
    await client.models.deleteFile({
      model: 'world-borealis',
      root: studio.root,
      path: `diffusion_models/${bf16}`,
    });
    await inFolder('fp8');
    await client.models.download({ files: [ref] });
    await inFolder('bf16');
  });
});

describe('download, presence and visibility', () => {
  it('downloads a model: partial, complete, then it is listed and generates with the chosen files', async () => {
    const studio = await startCatalog({ gpuMb: GB12 });
    const { client } = studio;
    expect((await client.models.list()).map((model) => model.id)).not.toContain('world-aurora');
    const withMissing = await client.models.list({ missing: true });
    expect(withMissing.find((model) => model.id === 'world-aurora')?.files).toMatchObject({
      installed: 'none',
    });
    expect(withMissing.filter((model) => model.default === true).map((model) => model.id)).toEqual(
      (await client.models.list())
        .filter((model) => model.default === true)
        .map((model) => model.id),
    );
    expect((await client.models.files()).map((target) => target.id)).not.toContain('world-aurora');

    await client.models.download({ targets: ['world-aurora'] });
    expect((await rowsOf(studio))['world-aurora']?.installed).toMatch(
      /downloading|partial|complete/,
    );
    await waitFor(
      async () => (await rowsOf(studio))['world-aurora']?.installed === 'complete',
      'Aurora to download',
    );
    const row = (await rowsOf(studio))['world-aurora'];
    expect(row?.missingBytes).toBe(0);
    expect((await client.models.list()).map((model) => model.id)).toContain('world-aurora');
    expect(
      (await client.models.list()).find((model) => model.id === 'world-aurora')?.files,
    ).toMatchObject({ installed: 'complete', missingBytes: 0 });

    const { turnId } = await client.generate.submit({
      projectId: studio.project.id,
      threadId: studio.thread.id,
      model: 'world-aurora',
      mode: 't2i',
      profile: 'sketch',
      prompt: 'a lighthouse',
      seeds: [3],
    });
    await waitFor(async () => {
      const jobs = await client.jobs.list({ turnId });
      return jobs.length > 0 && jobs.every((job) => job.state === 'done');
    }, 'the job to end');
    const graph = JSON.stringify(studio.engine().graphs.at(-1));
    expect(graph).toContain(diffusionFileName('world-aurora'));
    expect(graph).toContain('world_shared_encoder.safetensors');
  });

  it('shows a half-present model in «Встановлені» but not in models.list, and keeps it out of `installed` with the facet counts following', async () => {
    const studio = await startCatalog({ gpuMb: GB12 });
    const { client } = studio;
    const installedIds = async () =>
      (await catalogOf(studio, { installed: true })).items
        .filter((item) => item.id.startsWith('world-'))
        .map((item) => item.id);
    expect(await installedIds()).toEqual([]);

    studio.put('world_shared_encoder.safetensors');

    const row = (await rowsOf(studio))['world-borealis'];
    expect(row?.installed).toBe('partial');
    expect(row?.missingBytes).toBeGreaterThan(0);
    expect((await client.models.files()).map((target) => target.id)).toContain('world-borealis');
    expect((await client.models.list()).map((model) => model.id)).not.toContain('world-borealis');
    expect(await installedIds()).toEqual([]);
    const makers = await client.models.catalogFacets({
      installed: true,
      filters: { memory: 'all' },
    });
    expect(
      makers
        .find((facet) => facet.field === 'maker')
        ?.values.reduce((sum, value) => sum + value.count, 0),
    ).toBe(0);
    // a copy of the wrong size is no copy
    studio.put('world_cirrus_encoder.safetensors');
    expect((await rowsOf(studio))['world-cirrus']?.installed).toBe('partial');
  });
});

describe('models.params', () => {
  it('refuses a value the model does not accept, or a model that is not there, and touches nothing', async () => {
    const { client } = await startCatalog({ gpuMb: GB12 });

    const range = await refusalOf(
      client.settings.set({ models: { params: { 'world-cirrus': { cfg: 7 } } } }),
    );
    const unknown = await refusalOf(
      client.settings.set({ models: { params: { nobody: { sampler: 'euler' } } } }),
    );

    expect(range.code).toBe('INVALID_INPUT');
    expect(range.data).toMatchObject({
      key: 'models.params',
      model: 'world-cirrus',
      field: 'cfg',
      reason: 'range',
    });
    expect(unknown.data).toMatchObject({ key: 'models.params', model: 'nobody' });
    expect((await client.settings.get()).models.params).toEqual({});
  });
});

describe('the Hugging Face door over the studio', () => {
  /** A repo of one model file: its header as the bytes, its size as the fake lists it. */
  const imageRepo = (id: string, header: unknown, gib: number): FakeRepo => ({
    id,
    pipelineTag: 'text-to-image',
    tags: ['text-to-image'],
    downloads: 100,
    sizes: { 'model.safetensors': Math.round(gib * 1024 ** 3) },
    files: { 'model.safetensors': safetensorsBytes(header, 'weights') },
  });

  it('lists the repos beside the index once the list has arrived, reads the ones shown, and answers a wide search with the repos that cannot run', async () => {
    const studio = await startCatalog({ gpuMb: GB12 });
    studio.hf.add([
      imageRepo('acme/sketch-xl', whole(2), 6.9),
      imageRepo('acme/te-only', encoder(), 9.8),
    ]);
    const hubRows = async (input: Parameters<Catalog['client']['models']['catalog']>[0] = {}) =>
      (await catalogOf(studio, input)).items.filter((item) => item.source === 'hub');

    // the list is not waited for: it arrives in the background and the studio says so
    await waitFor(async () => (await hubRows()).length > 0, 'the repos to be listed');
    // the reader takes the shown repos in turn: a row is pending until its own read has ended, so the rows stand only once none is
    await waitFor(async () => {
      const rows = await hubRows();
      return (
        rows.some((row) => row.hub?.state === 'runs') &&
        rows.every((row) => row.hub?.state !== 'pending')
      );
    }, 'the shown repos to be read');
    expect((await hubRows()).map((row) => [row.hub?.repo, row.hub?.state])).toEqual([
      ['acme/sketch-xl', 'runs'],
    ]);

    // a search lists what cannot run, with its reason; the repo it names opens by its own page
    await waitFor(
      async () => (await hubRows({ search: 'te-only' })).some((row) => row.hub?.refusal === 'part'),
      'the encoder to be read',
    );
    const [found] = await hubRows({ search: 'te-only' });
    expect(found).toMatchObject({
      unbuilt: expect.any(String) as unknown,
      hub: { state: 'refused' },
    });
    const page = await studio.client.models.detail({ id: found?.id ?? '', repo: 'acme/te-only' });
    expect(page.hubFiles).toMatchObject([{ path: 'model.safetensors', state: 'refused' }]);
  });
});
