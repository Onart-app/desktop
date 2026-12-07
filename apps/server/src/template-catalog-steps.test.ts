import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TEMPLATE_ENTRIES, TEMPLATE_OBJECT_INFO } from '@onart/comfy-template';
import { makeEntryStore, makeTemplateIndexSource } from '@onart/infra';
import { makeFakePypi } from '@onart/infra/testing';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { bundledNodeList } from './engine-node-list.ts';
import { makeTemplateCatalog } from './template-catalog.ts';
import { fakeHub } from './testing/template-index.ts';

import type { Manifest, TemplateEntry } from '@onart/contracts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'server-template-steps-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const shippedOf = (id: string): TemplateEntry => {
  const entry = TEMPLATE_ENTRIES.find((one) => one.manifest.id === id);
  if (entry === undefined) {
    throw new Error(`${id} is not shipped`);
  }
  return entry;
};

/** A copy of a shipped entry as an older build stored it: a generic range, 20 steps and no distilled fact in every profile, the blanket 4096 slider end, no pixel count and a 2752 Detail. */
function olderOf(entry: TemplateEntry): TemplateEntry {
  const older = structuredClone(entry);
  const { manifest } = older;
  if (manifest.limits !== undefined) {
    manifest.limits.maxSide = 4096;
    delete manifest.limits.maxPixels;
  }
  manifest.profiles.standard.longSide = 1024;
  manifest.profiles.detail.longSide = 2752;
  manifest.defaults.steps = 20;
  manifest.advanced = { ...manifest.advanced, steps: [1, 50] };
  for (const key of ['sketch', 'standard', 'detail'] as const) {
    manifest.profiles[key].steps = 20;
  }
  if (manifest.catalog !== undefined) {
    delete manifest.catalog.distilled;
  }
  return older;
}

/** What a joined entry has of the seed's: the steps facts and the sizes (the three profiles' long sides). */
const seedFactsOf = (manifest: Manifest | undefined) => ({
  range: manifest?.advanced?.steps,
  steps: manifest?.defaults.steps,
  distilled: manifest?.catalog?.distilled,
  profileSteps: Object.values(manifest?.profiles ?? {}).map((profile) => profile.steps),
  sides: Object.values(manifest?.profiles ?? {}).map((profile) => profile.longSide),
});

/** The size bounds of a manifest: its longest side and the most pixels. */
const boundsOf = (manifest: Manifest | undefined) => ({
  maxSide: manifest?.limits?.maxSide,
  maxPixels: manifest?.limits?.maxPixels,
});

function expectSeedFacts(joined: Manifest | undefined, seed: Manifest): void {
  expect(seedFactsOf(joined)).toEqual(seedFactsOf(seed));
  expect(boundsOf(joined)).toEqual(boundsOf(seed));
}

it('gives a stored entry of the same graph the seed steps and sizes and leaves one of another graph its own', async () => {
  const turbo = shippedOf('image-qwen-image-2-1-turbo-t2i');
  const flux = shippedOf('flux1-schnell');
  const otherGraph = { ...olderOf(flux), graphSha256: 'f'.repeat(64) };
  const store = makeEntryStore({ dir: join(dir, 'catalog') });
  await store.commit(
    { ...(await store.read()), entries: [olderOf(turbo), otherGraph] },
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
  const manifests = catalog.adapters().map((adapter) => adapter.manifest);

  const joined = manifests.find((manifest) => manifest.id === turbo.manifest.id);
  expectSeedFacts(joined, turbo.manifest);
  expect(joined?.limits).toMatchObject({ maxSide: 2752, maxPixels: 4_300_800 });
  expect(joined?.profiles.standard.longSide).toBe(1280);
  expect(joined?.profiles.detail.longSide).toBe(2064);

  const own = manifests
    .filter((manifest) => manifest.id === flux.manifest.id)
    .filter((manifest) => manifest.defaults.steps === 20 && manifest.advanced?.steps?.[1] === 50);
  expect(own.map((manifest) => manifest.profiles.detail.steps)).toEqual([20]);
  expect(own.map((manifest) => manifest.profiles.detail.longSide)).toEqual([2752]);
});
