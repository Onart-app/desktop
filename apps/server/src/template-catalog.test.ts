import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TEMPLATE_ENTRIES, TEMPLATE_OBJECT_INFO } from '@onart/comfy-template';
import { COMFY_TEMPLATES_VERSION, roleVariant } from '@onart/contracts';
import { ENGINE_UPDATE } from '@onart/core';
import { KEPT_VERSIONS, makeEntryStore, makeTemplateIndexSource } from '@onart/infra';
import { makeFakePypi } from '@onart/infra/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildAdapterRegistry } from './adapters.ts';
import { bundledNodeList } from './engine-node-list.ts';
import { makeTemplateCatalog, TEMPLATE_RETRY_MS, TEMPLATE_STALE_MS } from './template-catalog.ts';
import {
  fakeHub,
  NEW_TEMPLATE,
  shippedRelease,
  withNew,
  withTemplates,
} from './testing/template-index.ts';

import type { TemplateCatalog } from './template-catalog.ts';
import type { TemplateEntry } from '@onart/contracts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'server-template-catalog-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A catalog over a fake PyPI and Hugging Face and a store in the temp folder, on a clock the test moves. */
function world(withHeader = false) {
  const pypi = makeFakePypi();
  const hub = fakeHub();
  const store = makeEntryStore({ dir: join(dir, 'catalog') });
  const clock = { at: Date.now() };
  const warnings: unknown[] = [];
  const catalog = makeTemplateCatalog({
    seed: TEMPLATE_ENTRIES,
    postprocess: [],
    fixture: TEMPLATE_OBJECT_INFO,
    door: {
      source: makeTemplateIndexSource({ fetch: pypi.fetch, dir: join(dir, 'wheels') }),
      lookup: hub.lookup,
      search: hub.search,
      ...(withHeader ? { header: hub.header } : {}),
      store,
      thumb: () => Promise.resolve(undefined),
      now: () => clock.at,
    },
    nodeList: bundledNodeList,
    log: { info: () => undefined, warn: (...args: unknown[]) => warnings.push(args) } as never,
  });
  return { pypi, hub, store, clock, catalog, warnings };
}

/** The nth shipped entry. */
function shipped(n: number): TemplateEntry {
  const entry = TEMPLATE_ENTRIES[n];
  if (entry === undefined) {
    throw new Error(`no shipped entry ${String(n)}`);
  }
  return entry;
}

describe('the catalog of templates', () => {
  it('lists the shipped entries before any refresh and reaches no source at boot', () => {
    const { catalog, pypi } = world();
    expect(catalog.adapters().map((adapter) => adapter.manifest.id)).toEqual(
      TEMPLATE_ENTRIES.map((entry) => entry.manifest.id),
    );
    expect(pypi.calls).toEqual([]);
  });

  it('builds the 13 shipped templates to the same graph hashes and stores them', async () => {
    const { catalog, pypi, store } = world();
    pypi.publish(shippedRelease('0.2.0'));
    await catalog.refreshIfStale();
    const stored = await store.read();
    expect(stored.unbuilt).toEqual([]);
    expect(stored.entries.map((entry) => entry.graphSha256).toSorted()).toEqual(
      TEMPLATE_ENTRIES.map((entry) => entry.graphSha256).toSorted(),
    );
    expect(catalog.adapters().map((adapter) => adapter.manifest.version)).toEqual(
      TEMPLATE_ENTRIES.map((entry) => entry.manifest.version),
    );
  });

  it('shows a template the index adds after a refresh, with its picture, and refreshes once an hour, one at a time', async () => {
    const { catalog, pypi, clock } = world();
    expect(catalog.version()).toBe(COMFY_TEMPLATES_VERSION);
    pypi.publish(shippedRelease('0.2.0'));
    await Promise.all([catalog.refreshIfStale(), catalog.refreshIfStale()]);
    const first = pypi.calls.length;
    await catalog.refreshIfStale();
    expect(pypi.calls).toHaveLength(first);

    pypi.publish(withNew(shippedRelease('0.2.1'), '0.2.1'));
    clock.at += 2 * TEMPLATE_STALE_MS;
    await catalog.refreshIfStale();
    const added = catalog.adapters().find((adapter) => adapter.manifest.id === 'image-new-model');
    expect(added?.manifest.catalog?.template?.name).toBe('image_new_model');
    expect(added?.manifest.license).toMatchObject({ name: 'apache-2.0', commercial: 'yes' });
    expect(catalog.adapters()).toHaveLength(TEMPLATE_ENTRIES.length + 1);
    expect(catalog.remoteThumbs?.has('image-new-model')).toBe(true);
    expect(catalog.version()).toBe('0.2.1');
  });

  it('changes nothing when a refresh fails, and waits before it tries again', async () => {
    const { catalog, pypi, hub, store, clock, warnings } = world();
    pypi.publish(shippedRelease('0.2.0'));
    await catalog.refreshIfStale();
    const before = await store.read();
    const ids = catalog.adapters().map((adapter) => adapter.manifest.id);

    pypi.publish(withNew(shippedRelease('0.2.1'), '0.2.1'));
    hub.down.value = true;
    clock.at += 2 * TEMPLATE_STALE_MS;
    await catalog.refreshIfStale();
    // the overlay's notes about the fake index are warnings too; the refresh that failed is one
    expect(
      warnings.filter(
        (args) => (args as unknown[])[1] === 'the template catalog was not refreshed',
      ),
    ).toHaveLength(1);
    expect(catalog.adapters().map((adapter) => adapter.manifest.id)).toEqual(ids);
    expect(await store.read()).toEqual({ ...before, at: expect.any(Number) as number });
    const calls = pypi.calls.length;
    await catalog.refreshIfStale();
    expect(pypi.calls).toHaveLength(calls);

    hub.down.value = false;
    clock.at += TEMPLATE_RETRY_MS + 1;
    await catalog.refreshIfStale();
    expect(catalog.adapters()).toHaveLength(ids.length + 1);
  });

  it('keeps serving what the last refresh built when the next start has no network', async () => {
    const { catalog, pypi, store, clock } = world();
    pypi.publish(withNew(shippedRelease('0.2.0'), '0.2.0'));
    await catalog.refreshIfStale();

    const restarted = makeTemplateCatalog({
      seed: TEMPLATE_ENTRIES,
      postprocess: [],
      fixture: TEMPLATE_OBJECT_INFO,
      door: {
        source: () => Promise.reject(new Error('offline')),
        lookup: () => Promise.reject(new Error('offline')),
        search: () => Promise.reject(new Error('offline')),
        store,
        thumb: () => Promise.resolve(undefined),
        now: () => clock.at + TEMPLATE_STALE_MS * 2,
      },
      nodeList: bundledNodeList,
      log: { info: () => undefined, warn: () => undefined } as never,
    });
    await restarted.load();
    expect(restarted.adapters().map((adapter) => adapter.manifest.id)).toContain('image-new-model');
    await restarted.refreshIfStale();
    expect(restarted.adapters().map((adapter) => adapter.manifest.id)).toContain('image-new-model');
  });

  it('lists a template whose build throws with its reason, and the others still build', async () => {
    const { catalog, pypi } = world();
    const release = withNew(shippedRelease('0.2.0'), '0.2.0');
    pypi.publish({
      ...release,
      rows: [
        ...release.rows,
        { name: 'image_broken', title: 'Broken', mediaType: 'image', openSource: true },
        { name: 'image_unreadable', mediaType: 'image', openSource: true },
      ],
      workflows: {
        ...release.workflows,
        image_broken: { nodes: [{ type: 'SaveImage', inputs: 7 }], links: 7 },
        image_unreadable: { nodes: 7 },
      },
    });
    await catalog.refreshIfStale();
    expect(catalog.adapters().map((adapter) => adapter.manifest.id)).toContain('image-new-model');
    expect(catalog.unbuilt().map((row) => row.template)).toEqual(['image_broken']);
  });

  it('never lets a new template become a version of a model another template holds', async () => {
    const { catalog, pypi, store, clock } = world();
    pypi.publish(
      withTemplates(shippedRelease('0.2.0'), '0.2.0', [
        { ...NEW_TEMPLATE, name: 'flux1_dev', title: 'Another Flux' },
      ]),
    );
    await catalog.refreshIfStale();
    clock.at += 2 * TEMPLATE_STALE_MS;
    await catalog.refreshIfStale();
    const flux = (await store.read()).entries.filter((entry) => entry.manifest.id === 'flux1-dev');
    expect(flux.map((entry) => entry.manifest.catalog?.template?.name)).toEqual([
      'flux_dev_full_text_to_image',
    ]);
    const other = catalog
      .adapters()
      .find((adapter) => adapter.manifest.catalog?.template?.name === 'flux1_dev');
    expect(other?.manifest.id).toMatch(/^flux1-dev-[0-9a-f]{8}$/);
  });

  it('lists a template that does not build with its reason, and a newer engine reads as such, with the signature of its main file', async () => {
    const { catalog, pypi } = world(true);
    pypi.publish(
      withNew(shippedRelease('0.2.0'), '0.2.0', (text) =>
        text.replaceAll('"VAEDecode"', '"FutureDecode"'),
      ),
    );
    await catalog.refreshIfStale();
    expect(catalog.unbuilt()).toEqual([
      expect.objectContaining({
        id: 'image-new-model',
        template: 'image_new_model',
        reason: expect.stringContaining(ENGINE_UPDATE) as string,
        cause: { code: 'engine-update', node: 'FutureDecode' },
        signature: {
          exact: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
          names: expect.any(String) as string,
        },
      }),
    ]);
    expect(catalog.adapters().map((adapter) => adapter.manifest.id)).not.toContain(
      'image-new-model',
    );
  });

  it('keeps a variant id a stored request names when the graph changes into a new version', async () => {
    const { catalog, pypi, store, clock } = world();
    const release = shippedRelease('0.2.0');
    pypi.publish(release);
    await catalog.refreshIfStale();

    const sdxl = release.workflows.image_sdxl_simple;
    pypi.publish({
      ...release,
      version: '0.2.1',
      workflows: {
        ...release.workflows,
        image_sdxl_simple: JSON.parse(
          JSON.stringify(sdxl).replace('"randomize",25', '"randomize",30'),
        ),
      },
    });
    clock.at += 2 * TEMPLATE_STALE_MS;
    await catalog.refreshIfStale();

    const registry = buildAdapterRegistry({ mode: 'dev' }, catalog);
    const manifest = registry.get('sdxl-base')?.manifest;
    expect(manifest?.version).toBe('1.0.1');
    expect(
      manifest === undefined ? undefined : roleVariant(manifest, 'checkpoint', 'fp16').id,
    ).toBe('fp16');
    const versions = (await store.read()).entries
      .filter((entry) => entry.manifest.id === 'sdxl-base')
      .map((entry) => entry.manifest.version);
    expect(versions.toSorted()).toEqual(['1.0.0', '1.0.1']);
  });
});

describe('the version an entry serves', () => {
  /** The shipped SDXL template with a graph the index changed. */
  const changedSdxl = (version: string) => {
    const release = shippedRelease(version);
    const text = JSON.stringify(release.workflows.image_sdxl_simple);
    return {
      ...release,
      workflows: {
        ...release.workflows,
        image_sdxl_simple: JSON.parse(text.replace('"randomize",25', '"randomize",30')) as unknown,
      },
    };
  };
  const servedVersion = (catalog: TemplateCatalog): string | undefined =>
    catalog.adapters().find((adapter) => adapter.manifest.id === 'sdxl-base')?.manifest.version;

  it('keeps an installed entry on its version across a refresh and a restart; the store has the new one, and it moves once nothing is installed', async () => {
    const { catalog, pypi, store, clock } = world();
    let installed = true;
    catalog.bindInstalled(() => Promise.resolve(installed));
    pypi.publish(shippedRelease('0.2.0'));
    await catalog.refreshIfStale();

    pypi.publish(changedSdxl('0.2.1'));
    clock.at += 2 * TEMPLATE_STALE_MS;
    await catalog.refreshIfStale();
    expect(servedVersion(catalog)).toBe('1.0.0');
    const stored = await store.read();
    expect(
      stored.entries
        .filter((one) => one.manifest.id === 'sdxl-base')
        .map((one) => one.manifest.version)
        .toSorted(),
    ).toEqual(['1.0.0', '1.0.1']);

    const restarted = makeTemplateCatalog({
      seed: TEMPLATE_ENTRIES,
      postprocess: [],
      fixture: TEMPLATE_OBJECT_INFO,
      door: {
        source: () => Promise.reject(new Error('offline')),
        lookup: () => Promise.reject(new Error('offline')),
        search: () => Promise.reject(new Error('offline')),
        store,
        thumb: () => Promise.resolve(undefined),
      },
      nodeList: bundledNodeList,
      log: { info: () => undefined, warn: () => undefined } as never,
    });
    await restarted.load();
    expect(servedVersion(restarted)).toBe('1.0.0');

    installed = false;
    clock.at += 2 * TEMPLATE_STALE_MS;
    await catalog.refreshIfStale();
    expect(servedVersion(catalog)).toBe('1.0.1');
  });

  it('tells the readers only when a refresh changed the store, never when it failed', async () => {
    const pypi = makeFakePypi();
    const hub = fakeHub();
    const clock = { at: Date.now() };
    let told = 0;
    const catalog = makeTemplateCatalog({
      seed: TEMPLATE_ENTRIES,
      postprocess: [],
      fixture: TEMPLATE_OBJECT_INFO,
      door: {
        source: makeTemplateIndexSource({ fetch: pypi.fetch, dir: join(dir, 'wheels') }),
        lookup: hub.lookup,
        search: hub.search,
        store: makeEntryStore({ dir: join(dir, 'catalog') }),
        thumb: () => Promise.resolve(undefined),
        now: () => clock.at,
      },
      nodeList: bundledNodeList,
      log: { info: () => undefined, warn: () => undefined } as never,
      onChanged: () => {
        told += 1;
      },
    });
    pypi.publish(shippedRelease('0.2.0'));
    await catalog.refreshIfStale();
    expect(told).toBe(1);

    clock.at += 2 * TEMPLATE_STALE_MS;
    await catalog.refreshIfStale();
    expect(told).toBe(1);

    pypi.publish(withNew(shippedRelease('0.2.1'), '0.2.1'));
    hub.down.value = true;
    clock.at += 2 * TEMPLATE_STALE_MS;
    await catalog.refreshIfStale();
    expect(told).toBe(1);

    hub.down.value = false;
    clock.at += 2 * TEMPLATE_STALE_MS;
    await catalog.refreshIfStale();
    expect(told).toBe(2);
  });
});

describe('the entry store', () => {
  const sample = shipped(0);
  const version = (n: number): TemplateEntry => ({
    ...sample,
    manifest: { ...sample.manifest, version: `1.0.${String(n)}` },
    graphSha256: String(n).padStart(64, '0'),
  });

  it('leaves the store as it was when a commit cannot finish', async () => {
    const root = join(dir, 'store');
    const store = makeEntryStore({ dir: root });
    const other = shipped(1);
    mkdirSync(root, { recursive: true });
    writeFileSync(join(root, other.manifest.id), 'a file where the folder should be');
    await expect(
      store.commit({ entries: [sample, other], unbuilt: [] }, () => false),
    ).rejects.toThrow(/Cannot store/);
    expect(readdirSync(root).toSorted()).toEqual(
      [sample.manifest.id, other.manifest.id].toSorted(),
    );
    expect(readdirSync(join(root, sample.manifest.id))).toEqual([]);
  });

  it('puts back an entry it replaced when the commit cannot finish', async () => {
    const root = join(dir, 'store');
    const store = makeEntryStore({ dir: root });
    await store.commit({ entries: [sample], unbuilt: [] }, () => true);
    rmSync(join(root, 'catalog.json'));
    mkdirSync(join(root, 'catalog.json', 'in-the-way'), { recursive: true });
    const renamed = {
      ...sample,
      manifest: { ...sample.manifest, label: 'Another label' },
    };

    await expect(store.commit({ entries: [renamed], unbuilt: [] }, () => true)).rejects.toThrow(
      /Cannot store/,
    );

    const [kept] = (await store.read()).entries;
    expect(kept?.manifest.label).toBe(sample.manifest.label);
  });

  it('keeps the newest versions of an entry and any version something names', async () => {
    const store = makeEntryStore({ dir: join(dir, 'store') });
    const total = KEPT_VERSIONS + 2;
    const all = Array.from({ length: total }, (_, at) => version(at + 1));
    await store.commit(
      { entries: all, unbuilt: [] },
      (entry) => entry.manifest.version === '1.0.1',
    );
    const kept = (await store.read()).entries.map((entry) => entry.manifest.version);
    const newest = Array.from({ length: KEPT_VERSIONS }, (_, at) => `1.0.${String(total - at)}`);
    expect(kept.toSorted()).toEqual(['1.0.1', ...newest].toSorted());
  });

  it('sweeps the staging files a commit that died left behind', async () => {
    const root = join(dir, 'store');
    const store = makeEntryStore({ dir: root });
    mkdirSync(join(root, sample.manifest.id), { recursive: true });
    writeFileSync(join(root, sample.manifest.id, 'x.json.dead.part'), 'half');
    writeFileSync(join(root, 'catalog.json.dead.part'), 'half');
    await store.commit({ entries: [sample], unbuilt: [] }, () => false);
    const left = readdirSync(root, { recursive: true }).map(String);
    expect(left.filter((name) => name.endsWith('.part'))).toEqual([]);
  });

  it('reads back the version of the index the last build came from, and the unbuilt rows', async () => {
    const store = makeEntryStore({ dir: join(dir, 'store-index') });
    const row = { id: 'x', template: 'x', title: 'X', reason: 'why' };
    await store.commit({ entries: [sample], unbuilt: [row], indexVersion: '0.12.0' }, () => false);
    expect(await store.read()).toMatchObject({ indexVersion: '0.12.0', unbuilt: [row] });
  });
});
