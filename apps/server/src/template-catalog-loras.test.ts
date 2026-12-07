import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TEMPLATE_ENTRIES, TEMPLATE_OBJECT_INFO } from '@onart/comfy-template';
import { makeEntryStore, makeTemplateIndexSource } from '@onart/infra';
import { makeFakePypi } from '@onart/infra/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { bundledNodeList } from './engine-node-list.ts';
import { makeTemplateCatalog, TEMPLATE_STALE_MS } from './template-catalog.ts';
import { fakeHub, shippedRelease } from './testing/template-index.ts';

import type { TemplateEntry } from '@onart/contracts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'server-template-loras-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('what suits a model in a store older than the engine’s own lists', () => {
  /** The entry as an older build stored it: a common list with the template's pick in it. */
  const withCommonList = (entry: TemplateEntry): TemplateEntry => {
    const copy = structuredClone(entry);
    const { advanced, defaults } = copy.manifest;
    if (advanced?.sampler !== undefined) {
      advanced.sampler = [...new Set([defaults.sampler ?? 'euler', 'euler', 'heun', 'uni_pc'])];
    }
    return copy;
  };
  const sdxlOf = (entries: readonly { manifest: TemplateEntry['manifest'] }[]) =>
    entries.find((one) => one.manifest.id === 'sdxl-base')?.manifest;
  const seedSampler = TEMPLATE_ENTRIES.find((one) => one.manifest.id === 'sdxl-base')?.manifest
    .advanced?.sampler;
  const catalogOver = (
    store: ReturnType<typeof makeEntryStore>,
    seed: readonly TemplateEntry[],
    pypi: ReturnType<typeof makeFakePypi>,
  ) => {
    const hub = fakeHub();
    return makeTemplateCatalog({
      seed,
      postprocess: [],
      fixture: TEMPLATE_OBJECT_INFO,
      nodeList: bundledNodeList,
      door: {
        source: makeTemplateIndexSource({ fetch: pypi.fetch, dir: join(dir, 'wheels') }),
        lookup: hub.lookup,
        search: hub.search,
        store,
        thumb: () => Promise.resolve(undefined),
        now: () => Date.now() + TEMPLATE_STALE_MS * 2,
      },
      log: { info: () => undefined, warn: () => undefined } as never,
    });
  };

  it('reads the seed’s at the start, with the same graph, version and default', async () => {
    const store = makeEntryStore({ dir: join(dir, 'catalog') });
    await store.commit(
      { entries: TEMPLATE_ENTRIES.map(withCommonList), unbuilt: [], indexVersion: '0.1.0' },
      () => true,
    );
    const catalog = catalogOver(store, TEMPLATE_ENTRIES, makeFakePypi());

    await catalog.load();

    const served = sdxlOf(catalog.adapters());
    expect(served?.advanced?.sampler).toEqual(seedSampler);
    expect(served?.version).toBe('1.0.0');
  });

  it('takes the fresh build’s at a refresh when no seed holds that graph, and writes it to the store', async () => {
    const store = makeEntryStore({ dir: join(dir, 'catalog') });
    await store.commit(
      { entries: TEMPLATE_ENTRIES.map(withCommonList), unbuilt: [], indexVersion: '0.1.0' },
      () => true,
    );
    const pypi = makeFakePypi();
    pypi.publish(shippedRelease('0.2.0'));
    const catalog = catalogOver(store, [], pypi);
    catalog.bindInstalled(() => Promise.resolve(true));

    await catalog.refreshIfStale();

    expect(sdxlOf(catalog.adapters())?.advanced?.sampler).toEqual(seedSampler);
    expect(sdxlOf((await store.read()).entries)?.advanced?.sampler).toEqual(seedSampler);
  });
});

describe('the LoRA block of an entry', () => {
  /** The seed as a store older than the LoRA block holds it: no `loras` and no model output. */
  const withoutLoras = (entry: TemplateEntry): TemplateEntry => {
    const copy = structuredClone(entry);
    delete copy.manifest.loras;
    delete copy.bindings.model;
    return copy;
  };
  const sdxlSeed = (): TemplateEntry => {
    const found = TEMPLATE_ENTRIES.find((entry) => entry.manifest.id === 'sdxl-base');
    if (found === undefined) {
      throw new Error('no sdxl-base among the seeds');
    }
    return found;
  };

  it('is given to an entry with the same graph at a refresh, installed or not, with its version and graph untouched, and names the base the search found', async () => {
    const pypi = makeFakePypi();
    const hub = fakeHub();
    const store = makeEntryStore({ dir: join(dir, 'catalog') });
    const catalog = makeTemplateCatalog({
      seed: TEMPLATE_ENTRIES.map((entry) =>
        entry.manifest.id === 'sdxl-base' ? withoutLoras(entry) : entry,
      ),
      postprocess: [],
      fixture: TEMPLATE_OBJECT_INFO,
      door: {
        source: makeTemplateIndexSource({ fetch: pypi.fetch, dir: join(dir, 'wheels') }),
        lookup: hub.lookup,
        search: (family) =>
          Promise.resolve(family === 'Fakefam' ? [{ id: 'acme/Fakefam', downloads: 5 }] : []),
        store,
        thumb: () => Promise.resolve(undefined),
      },
      nodeList: bundledNodeList,
      log: { info: () => undefined, warn: () => undefined } as never,
    });
    catalog.bindInstalled(() => Promise.resolve(true));
    const sdxl = (): TemplateEntry | undefined =>
      TEMPLATE_ENTRIES.find((entry) => entry.manifest.id === 'sdxl-base');
    const served = () => catalog.adapters().find((one) => one.manifest.id === 'sdxl-base');
    expect(served()?.manifest.loras).toBeUndefined();

    const release = shippedRelease('0.2.0');
    pypi.publish({
      ...release,
      rows: release.rows.map((row) =>
        (row as { name: string }).name === 'image_sdxl_simple'
          ? { ...row, models: ['Fakefam'] }
          : row,
      ),
    });
    await catalog.refreshIfStale();

    expect(served()?.manifest).toMatchObject({
      version: '1.0.0',
      loras: { hub: { baseModels: ['acme/Fakefam'] } },
    });
    expect(served()?.manifest.loras?.match.generic).toBe(true);
    const kept = (await store.read()).entries.filter((one) => one.manifest.id === 'sdxl-base');
    expect(kept.map((one) => [one.manifest.version, one.graphSha256])).toEqual([
      ['1.0.0', sdxl()?.graphSha256],
    ]);
    expect(kept[0]?.bindings.model).toEqual(sdxl()?.bindings.model);
  });

  it('reaches a store older than the LoRA block on disk: it survives a restart, says changed once, and moves no file', async () => {
    const pypi = makeFakePypi();
    const hub = fakeHub();
    const store = makeEntryStore({ dir: join(dir, 'catalog') });
    await store.commit(
      { entries: TEMPLATE_ENTRIES.map(withoutLoras), unbuilt: [], indexVersion: '0.1.0' },
      () => true,
    );
    let changed = 0;
    let at = Date.now() + TEMPLATE_STALE_MS * 2;
    const open = () =>
      makeTemplateCatalog({
        seed: TEMPLATE_ENTRIES,
        postprocess: [],
        fixture: TEMPLATE_OBJECT_INFO,
        door: {
          source: makeTemplateIndexSource({ fetch: pypi.fetch, dir: join(dir, 'wheels') }),
          lookup: hub.lookup,
          search: hub.search,
          store,
          thumb: () => Promise.resolve(undefined),
          now: () => at,
        },
        nodeList: bundledNodeList,
        log: { info: () => undefined, warn: () => undefined } as never,
        onChanged: () => {
          changed += 1;
        },
      });
    const sdxlOf = (one: ReturnType<typeof open>) =>
      one.adapters().find((adapter) => adapter.manifest.id === 'sdxl-base')?.manifest;
    const generic = { loras: { match: { generic: true } } };
    const seeded = sdxlSeed();

    const catalog = open();
    await catalog.load();
    // the seed of the same graph gives the block at once: no network, no wait for the store to go stale
    expect(sdxlOf(catalog)).toMatchObject(generic);

    pypi.publish(shippedRelease('0.2.0'));
    await catalog.refreshIfStale();
    const onDisk = (await store.read()).entries.find((one) => one.manifest.id === 'sdxl-base');
    expect(onDisk).toMatchObject({
      graphSha256: seeded.graphSha256,
      bindings: { model: seeded.bindings.model },
      manifest: { ...generic, sources: seeded.manifest.sources },
    });

    const told = changed;
    for (const hours of [2, 2]) {
      at += TEMPLATE_STALE_MS * hours;
      await catalog.refreshIfStale();
    }
    expect(changed).toBe(told);

    const restarted = open();
    await restarted.load();
    expect(sdxlOf(restarted)).toMatchObject(generic);
  });

  it('gives a stored block older than the text encoder’s binding the seed’s at the load, with no wait for a refresh', async () => {
    const store = makeEntryStore({ dir: join(dir, 'catalog') });
    const seeded = sdxlSeed();
    const older = structuredClone(seeded);
    delete older.bindings.clip;
    delete older.manifest.loras?.encoder;
    await store.commit({ entries: [older], unbuilt: [], indexVersion: '0.1.0' }, () => true);
    const catalog = makeTemplateCatalog({
      seed: [seeded],
      postprocess: [],
      fixture: TEMPLATE_OBJECT_INFO,
      door: {
        source: makeTemplateIndexSource({ fetch: makeFakePypi().fetch, dir: join(dir, 'wheels') }),
        lookup: fakeHub().lookup,
        search: fakeHub().search,
        store,
        thumb: () => Promise.resolve(undefined),
      },
      log: { info: () => undefined, warn: () => undefined } as never,
    });

    await catalog.load();

    const adapter = catalog.adapters().find((one) => one.manifest.id === 'sdxl-base');
    expect(adapter?.manifest.loras?.encoder).toBe(true);
  });

  it('keeps the files an unchanged graph already names when the source now says otherwise', async () => {
    const pypi = makeFakePypi();
    const hub = fakeHub();
    const store = makeEntryStore({ dir: join(dir, 'catalog') });
    const moved = withoutLoras(sdxlSeed());
    const role = Object.values(moved.manifest.sources ?? {})[0];
    if (role !== undefined) {
      role.folder = `${role.folder}/Old__repo`;
    }
    await store.commit({ entries: [moved], unbuilt: [], indexVersion: '0.1.0' }, () => true);
    const catalog = makeTemplateCatalog({
      seed: [],
      postprocess: [],
      fixture: TEMPLATE_OBJECT_INFO,
      door: {
        source: makeTemplateIndexSource({ fetch: pypi.fetch, dir: join(dir, 'wheels') }),
        lookup: hub.lookup,
        search: hub.search,
        store,
        thumb: () => Promise.resolve(undefined),
        now: () => Date.now() + TEMPLATE_STALE_MS * 2,
      },
      nodeList: bundledNodeList,
      log: { info: () => undefined, warn: () => undefined } as never,
    });
    pypi.publish(shippedRelease('0.2.0'));
    await catalog.refreshIfStale();

    const onDisk = (await store.read()).entries.find((one) => one.manifest.id === 'sdxl-base');
    expect(onDisk?.manifest).toMatchObject({
      sources: moved.manifest.sources,
      loras: { match: { generic: true } },
    });
  });
});
