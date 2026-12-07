import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TEMPLATE_ENTRIES, TEMPLATE_OBJECT_INFO } from '@onart/comfy-template';
import { makeEntryStore, makeTemplateIndexSource } from '@onart/infra';
import { makeFakePypi } from '@onart/infra/testing';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { bundledNodeList } from './engine-node-list.ts';
import { makeTemplateCatalog, TEMPLATE_STALE_MS } from './template-catalog.ts';
import { fakeHub, shippedRelease } from './testing/template-index.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'server-template-qwen-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

it('keeps the shipped Qwen entry at its own version through refreshes of the same index: no second row, no change told twice', async () => {
  const pypi = makeFakePypi();
  const hub = fakeHub();
  const clock = { at: Date.now() };
  const store = makeEntryStore({ dir: join(dir, 'catalog') });
  let told = 0;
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
    onChanged: () => {
      told += 1;
    },
  });
  const qwen = (versions: readonly { manifest: { id: string; version: string } }[]) =>
    versions
      .filter((entry) => entry.manifest.id === 'qwen-image-2.1')
      .map((entry) => entry.manifest.version);
  expect(qwen(catalog.adapters())).toEqual(['1.2.0']);
  pypi.publish(shippedRelease('0.2.0'));
  await catalog.refreshIfStale();
  clock.at += 2 * TEMPLATE_STALE_MS;
  await catalog.refreshIfStale();
  expect(told).toBe(1);
  expect(qwen((await store.read()).entries)).toEqual(['1.2.0']);
  expect(qwen(catalog.adapters())).toEqual(['1.2.0']);
});

it('serves no unbuilt row a stored catalog kept for the template the Qwen entry is built from', async () => {
  const store = makeEntryStore({ dir: join(dir, 'catalog') });
  const empty = await store.read();
  const row = {
    template: 'image_qwen_image_2_1_t2i',
    title: 'Qwen Image 2.1: Text to Image',
    reason: 'old',
  };
  const other = { id: 'image-other', template: 'image_other', title: 'Other', reason: 'old' };
  await store.commit(
    { ...empty, unbuilt: [{ id: 'image-qwen-image-2-1-t2i', ...row }, other] },
    () => true,
  );
  const catalog = makeTemplateCatalog({
    seed: TEMPLATE_ENTRIES,
    postprocess: [],
    fixture: TEMPLATE_OBJECT_INFO,
    door: {
      source: makeTemplateIndexSource({ fetch: makeFakePypi().fetch, dir: join(dir, 'wheels') }),
      lookup: fakeHub().lookup,
      search: fakeHub().search,
      store,
      thumb: () => Promise.resolve(undefined),
    },
    nodeList: bundledNodeList,
    log: { info: () => undefined, warn: () => undefined } as never,
  });
  await catalog.load();
  expect(catalog.unbuilt()).toEqual([other]);
});
