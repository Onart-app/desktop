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

import type { ModelAdapter } from '@onart/contracts';

const TURBO = 'image-qwen-image-2-1-turbo-t2i';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'server-template-turbo-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const turboOf = (adapters: readonly ModelAdapter[]): ModelAdapter[] =>
  adapters.filter((adapter) => adapter.manifest.id === TURBO);

it('lists the Turbo of Qwen-Image 2.1 once, with its int8 and bf16 files pinned and its licence known', () => {
  const catalog = makeTemplateCatalog({
    seed: TEMPLATE_ENTRIES,
    postprocess: [],
    fixture: TEMPLATE_OBJECT_INFO,
    nodeList: bundledNodeList,
    log: { info: () => undefined, warn: () => undefined } as never,
  });
  const rows = turboOf(catalog.adapters());
  expect(rows).toHaveLength(1);
  const diffusion = rows[0]?.manifest.sources?.diffusion;
  expect(diffusion?.default).toBe('int8_convrot');
  expect(diffusion?.variants.map((v) => [v.id, v.bytes, v.sha256])).toEqual([
    ['bf16', 14230280616, '8b74237a7f505773e2c66726fa696444b4c704585c93a347cff9044937f7914a'],
    [
      'int8_convrot',
      7256787829,
      '8144a0182964aa8403ad6dbc011db837304167d235161b9aabaa8532e967314c',
    ],
  ]);
  expect(rows[0]?.manifest.license.name).toBe('Qwen Research License');
});

it('lists the shipped Turbo once, with its own words, over the entry the studio once built for the template by itself', async () => {
  const shipped = TEMPLATE_ENTRIES.find((entry) => entry.manifest.id === TURBO);
  if (shipped === undefined) {
    throw new Error('the Turbo is not shipped');
  }
  const earlier = structuredClone(shipped);
  earlier.manifest.label = 'Qwen Image 2.1 Turbo';
  earlier.manifest.license = { name: 'невідома', commercial: 'unknown' };
  if (earlier.manifest.catalog !== undefined) {
    earlier.manifest.catalog.rank = 211;
  }
  const store = makeEntryStore({ dir: join(dir, 'catalog') });
  await store.commit({ ...(await store.read()), entries: [earlier] }, () => true);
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
  const rows = turboOf(catalog.adapters());
  expect(rows).toHaveLength(1);
  expect(rows[0]?.manifest).toMatchObject({
    label: shipped.manifest.label,
    license: shipped.manifest.license,
    catalog: { rank: shipped.manifest.catalog?.rank },
  });
});
