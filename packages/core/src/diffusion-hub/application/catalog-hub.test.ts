import { describe, expect, it } from 'vitest';

import { makeFakeMemory } from '../../system/testing/index.ts';
import { catalogManifest, makeFakePresence } from '../testing/index.ts';
import { BUDGET, makeFakeDiffusionHub } from '../testing/hub.ts';
import { makeDiffusionCatalog } from './catalog.ts';
import { makeDiffusionDetail } from './detail.ts';
import { makeDiffusionFacets } from './facets.ts';
import { makeDiffusionRows } from './rows.ts';

import { makeThumbIndex } from '../../hub/index.ts';
import { hubModelId } from '../domain/hub-repo.ts';

import type { FakeFile } from '../testing/hub.ts';

const SDXL_FILE: FakeFile = { path: 'm.safetensors', gib: 6.9, shapes: 'sdxl' };

/** The catalog over one model of the index, named by its card repo, and a door whose list holds that repo and another. */
function studio() {
  const world = makeFakeDiffusionHub();
  world.seed({ id: 'acme/in-the-index', downloads: 900, files: [SDXL_FILE] }, 'text-to-image');
  world.seed({ id: 'acme/stranger', downloads: 800, files: [SDXL_FILE] }, 'text-to-image');
  const presence = makeFakePresence();
  const deps = {
    manifests: () => [catalogManifest({ id: 'indexed', card: 'acme/in-the-index' })],
    presence: (manifest: Parameters<typeof presence.presence>[0]) => presence.presence(manifest),
    chosen: () => ({}),
    budgetMb: () => Promise.resolve(BUDGET.gpuTotalMb),
    memory: makeFakeMemory({ totalMb: BUDGET.ramTotalMb ?? 0, freeMb: 30_000 }),
    hub: world.hub,
  };
  const rows = makeDiffusionRows(deps);
  return {
    world,
    catalog: makeDiffusionCatalog(deps, rows),
    facets: makeDiffusionFacets(deps, rows),
    detail: makeDiffusionDetail(
      {
        ...deps,
        client: world.client,
        cache: world.cache,
        thumbs: makeThumbIndex(),
        clock: world.time.clock,
        params: () => ({}),
      },
      rows,
    ),
  };
}

describe('«Моделі зображень» with the Hugging Face door', () => {
  it('lists a repo an index model names as its card once, as the index’s row, and the others after the index', async () => {
    const { catalog, world } = studio();
    const page = await catalog({ filters: { memory: 'all' } });
    expect(page.items.map((row) => [row.id, row.source])).toEqual([
      ['indexed', 'template'],
      [hubModelId('acme/stranger'), 'hub'],
    ]);
    expect(page.fetch).toMatchObject({ state: 'fresh' });
    // only the repo shown is handed to the background reader
    await world.hub.settled();
    expect(world.client.calls.filter((call) => call.startsWith('repo:'))).toEqual([
      'repo:acme/stranger',
    ]);
  });

  it('answers a wide search with the repos of Hugging Face alone, an index model’s repo as that model’s row, a repo that cannot run counted', async () => {
    const { catalog, world } = studio();
    world.seed({ id: 'acme/in-the-index', files: [SDXL_FILE] }, 'search:sdxl');
    world.seed({ id: 'acme/other-sdxl', files: [SDXL_FILE] }, 'search:sdxl');
    world.seed(
      { id: 'acme/sdxl-encoder', files: [{ path: 'te.safetensors', gib: 9, shapes: 'encoder' }] },
      'search:sdxl',
    );
    await catalog({ search: 'sdxl', filters: { memory: 'all' } });
    await world.hub.settled();
    world.time.advance(2_000);
    const page = await catalog({ search: 'sdxl', filters: { memory: 'all' } });
    expect(page.items.map((row) => row.id)).toEqual([
      'indexed',
      hubModelId('acme/other-sdxl'),
      hubModelId('acme/sdxl-encoder'),
    ]);
    expect(page.total).toBe(3);
  });

  it('leaves 18+ repos out of the list unless the user asks for them, and counts the sources', async () => {
    const { catalog, facets, world } = studio();
    world.seed(
      { id: 'acme/adult', downloads: 700, tags: ['text-to-image', 'nsfw'], files: [SDXL_FILE] },
      'text-to-image',
    );
    const hidden = await catalog({ filters: { memory: 'all' } });
    expect(hidden.items.map((row) => row.hub?.repo)).toEqual([undefined, 'acme/stranger']);
    const shown = await catalog({ filters: { adult: 'show', memory: 'all' } });
    expect(shown.items.map((row) => row.hub?.repo)).toEqual([
      undefined,
      'acme/stranger',
      'acme/adult',
    ]);
    const counts = await facets({ field: 'provider', all: true, filters: { adult: 'show' } });
    expect(counts[0]?.values.find((one) => one.value === 'huggingface')?.count).toBe(3);
  });

  it('opens a repo’s page by its repo and refuses an id that is not its own', async () => {
    const { detail } = studio();
    const page = await detail({ id: hubModelId('acme/stranger'), repo: 'acme/stranger' });
    expect(page.hubFiles?.[0]).toMatchObject({
      path: 'm.safetensors',
      state: 'runs',
      chosen: true,
    });
    await expect(detail({ id: 'hf-other-00000000', repo: 'acme/stranger' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
