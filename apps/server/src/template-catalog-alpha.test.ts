import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TEMPLATE_ENTRIES, TEMPLATE_OBJECT_INFO } from '@onart/comfy-template';
import { makeEntryStore, makeTemplateIndexSource } from '@onart/infra';
import { makeFakePypi } from '@onart/infra/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { bundledNodeList } from './engine-node-list.ts';
import { makeTemplateCatalog, TEMPLATE_STALE_MS } from './template-catalog.ts';
import { fakeHub, shippedRelease, withNew } from './testing/template-index.ts';

import type { Manifest, TemplateEntry } from '@onart/contracts';
import type { FileHeaderReader } from '@onart/core';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'server-template-alpha-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A VAE header as a checkpoint carries it, with `channels` output channels. */
const vae = (channels: number): unknown => ({
  'first_stage_model.decoder.head.2.weight': { dtype: 'F16', shape: [channels, 96, 3, 3, 3] },
});

/** The sha256 of the one repo the catalog test adds (`NEW_HUB_REPO`). */
const NEW_SHA256 = 'ab'.repeat(32);

const sdxl = (): TemplateEntry => {
  const found = TEMPLATE_ENTRIES.find((entry) => entry.manifest.id === 'sdxl-base');
  if (found === undefined) {
    throw new Error('no sdxl-base among the seeds');
  }
  return found;
};

/** Refreshes a catalog seeded with `stored` over a header reader; resolves with the manifests it serves, by id. */
async function refreshed(
  stored: readonly TemplateEntry[],
  header: FileHeaderReader,
  release = shippedRelease('0.2.0'),
): Promise<Map<string, Manifest>> {
  const pypi = makeFakePypi();
  const hub = fakeHub();
  const store = makeEntryStore({ dir: join(dir, 'catalog') });
  await store.commit({ entries: [...stored], unbuilt: [], indexVersion: '0.1.0' }, () => true);
  const catalog = makeTemplateCatalog({
    seed: [],
    postprocess: [],
    fixture: TEMPLATE_OBJECT_INFO,
    door: {
      source: makeTemplateIndexSource({ fetch: pypi.fetch, dir: join(dir, 'wheels') }),
      lookup: hub.lookup,
      search: hub.search,
      header,
      store,
      thumb: () => Promise.resolve(undefined),
      now: () => Date.now() + TEMPLATE_STALE_MS * 2,
    },
    nodeList: bundledNodeList,
    log: { info: () => undefined, warn: () => undefined } as never,
  });
  pypi.publish(release);
  await catalog.refreshIfStale();
  return new Map(catalog.adapters().map((one) => [one.manifest.id, one.manifest]));
}

describe('a transparent background read from the entry’s own VAE', () => {
  it('is offered by an entry of an unchanged graph once its VAE writes four channels, with its graph, version and files untouched', async () => {
    const seed = sdxl();
    const served = await refreshed([seed], () => Promise.resolve(vae(4)));
    expect(served.get('sdxl-base')).toMatchObject({
      version: seed.manifest.version,
      features: { transparent: 'prompt' },
      dialect: { transparent: { suffix: expect.stringContaining('transparent') as unknown } },
      sources: seed.manifest.sources,
    });
    const onDisk = (await makeEntryStore({ dir: join(dir, 'catalog') }).read()).entries.filter(
      (one) => one.manifest.id === 'sdxl-base',
    );
    expect(onDisk.map((one) => one.graphSha256)).toEqual([seed.graphSha256]);
  });

  it('is withdrawn from a stored entry whose VAE writes three channels, and given to a new entry whose VAE writes four', async () => {
    const withIt = structuredClone(sdxl());
    withIt.manifest.features.transparent = 'prompt';
    withIt.manifest.dialect = { transparent: { suffix: ', transparent background' } };
    const newModel = (file: { sha256: string }): Promise<unknown> =>
      Promise.resolve(vae(file.sha256 === NEW_SHA256 ? 4 : 3));
    const served = await refreshed([withIt], newModel, withNew(shippedRelease('0.2.0'), '0.2.0'));
    expect(served.get('sdxl-base')?.features.transparent).toBe(false);
    expect(served.get('sdxl-base')?.dialect?.transparent).toBeUndefined();
    expect(served.get('image-new-model')).toMatchObject({ features: { transparent: 'prompt' } });
    expect(served.get('image-new-model')?.dialect?.transparent).toBeDefined();
  });

  it('keeps what a stored entry had when the header cannot be read, and gives a new entry nothing', async () => {
    const withIt = structuredClone(sdxl());
    withIt.manifest.features.transparent = 'prompt';
    withIt.manifest.dialect = { transparent: { suffix: ', transparent background' } };
    const down = (): Promise<unknown> => Promise.reject(new Error('offline'));
    const served = await refreshed([withIt], down);
    expect(served.get('sdxl-base')?.features.transparent).toBe('prompt');
    const plain = await refreshed([sdxl()], down);
    expect(plain.get('sdxl-base')?.features.transparent).toBe(false);
  });
});
