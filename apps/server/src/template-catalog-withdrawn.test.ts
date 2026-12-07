import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TEMPLATE_ENTRIES, TEMPLATE_OBJECT_INFO } from '@onart/comfy-template';
import { makeEntryStore, makeTemplateIndexSource } from '@onart/infra';
import { makeFakePypi } from '@onart/infra/testing';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { bundledNodeList } from './engine-node-list.ts';
import { makeTemplateCatalog, TEMPLATE_STALE_MS } from './template-catalog.ts';
import { fakeHub, shippedRelease, withNew } from './testing/template-index.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'server-template-withdrawn-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A studio over the temp folder's store, on a clock the test moves; a second call is the same store after a restart. */
function studio() {
  const pypi = makeFakePypi();
  const hub = fakeHub();
  const store = makeEntryStore({ dir: join(dir, 'catalog') });
  const clock = { at: Date.now() };
  const catalog = makeTemplateCatalog({
    seed: TEMPLATE_ENTRIES,
    postprocess: [],
    fixture: TEMPLATE_OBJECT_INFO,
    door: {
      source: makeTemplateIndexSource({ fetch: pypi.fetch, dir: join(dir, 'wheels') }),
      lookup: hub.lookup,
      search: hub.search,
      store,
      thumb: () => Promise.resolve(undefined),
      now: () => clock.at,
    },
    nodeList: bundledNodeList,
    log: { info: () => undefined, warn: () => undefined } as never,
  });
  const served = (): string[] => catalog.adapters().map((adapter) => adapter.manifest.id);
  return { pypi, store, clock, catalog, served };
}

const NEEDS_NEWER_ENGINE = (text: string): string =>
  text.replaceAll('"VAEDecode"', '"FutureDecode"');

it('keeps a stored entry the engine cannot run out of the catalog across a restart, on disk, and lets it back once its files are here', async () => {
  const first = studio();
  first.pypi.publish(withNew(shippedRelease('0.2.0'), '0.2.0'));
  await first.catalog.refreshIfStale();
  const built = (await first.store.read()).entries.find(
    (entry) => entry.manifest.id === 'image-new-model',
  );
  if (built === undefined) {
    throw new Error('the new template did not build');
  }
  const unrunnable = structuredClone(built);
  for (const node of Object.values(unrunnable.graph)) {
    node.class_type = node.class_type === 'VAEDecode' ? 'FutureDecode' : node.class_type;
  }
  await first.store.commit({ entries: [unrunnable], unbuilt: [] }, () => true);
  first.pypi.publish(withNew(shippedRelease('0.2.1'), '0.2.1', NEEDS_NEWER_ENGINE));
  first.clock.at += 2 * TEMPLATE_STALE_MS;
  await first.catalog.refreshIfStale();
  expect(first.served()).toContain('image-new-model'); // nothing can tell yet whether its files are here

  first.catalog.bindInstalled(() => Promise.resolve(false));
  first.clock.at += 2 * TEMPLATE_STALE_MS;
  await first.catalog.refreshIfStale();
  expect(first.served()).not.toContain('image-new-model');
  expect((await first.store.read()).entries.map((entry) => entry.manifest.id)).toContain(
    'image-new-model',
  );

  const restarted = studio();
  await restarted.catalog.load();
  expect(restarted.served()).not.toContain('image-new-model');
  expect(restarted.catalog.unbuilt().map((row) => row.template)).toContain('image_new_model');

  restarted.catalog.bindInstalled(() => Promise.resolve(true));
  restarted.pypi.publish(withNew(shippedRelease('0.2.1'), '0.2.1', NEEDS_NEWER_ENGINE));
  restarted.clock.at += 2 * TEMPLATE_STALE_MS;
  await restarted.catalog.refreshIfStale();
  expect(restarted.served()).toContain('image-new-model');
});
