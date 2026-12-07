import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { loadEngineObjectInfo, TEMPLATE_ENTRIES } from '@onart/comfy-template';
import { makeEntryStore, makeTemplateIndexSource } from '@onart/infra';
import { makeFakePypi } from '@onart/infra/testing';
import { afterEach, beforeEach, expect, it } from 'vitest';

import { makeTemplateCatalog } from './template-catalog.ts';
import { fakeHub, shippedRelease, withNew } from './testing/template-index.ts';

/** The engine's whole node list: a refresh refuses a reduced one. */
const whole = await loadEngineObjectInfo();

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'server-template-node-list-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A catalog over the temp folder's store, reading its node list from `list`; a second call is the same store after a restart. */
function studio(
  list?: () => Promise<{ id: string; info: Awaited<ReturnType<typeof loadEngineObjectInfo>> }>,
  warn: (data: object, line: string) => void = () => undefined,
) {
  const pypi = makeFakePypi();
  const hub = fakeHub();
  const store = makeEntryStore({ dir: join(dir, 'catalog') });
  const catalog = makeTemplateCatalog({
    seed: TEMPLATE_ENTRIES,
    postprocess: [],
    fixture: whole,
    door: {
      source: makeTemplateIndexSource({ fetch: pypi.fetch, dir: join(dir, 'wheels') }),
      lookup: hub.lookup,
      search: hub.search,
      store,
      thumb: () => Promise.resolve(undefined),
    },
    nodeList: list,
    log: { info: () => undefined, warn } as never,
  });
  return { pypi, store, catalog };
}

/** SDXL's workflow with a `ModelAttentionBackend` before the sampler, set to a backend the engine does not list. */
function withUnlistedBackend(text: string): string {
  const flow = JSON.parse(text) as {
    nodes: { id: number; type: string; inputs?: { name: string; link: number | null }[] }[];
    links: unknown[][];
  };
  const sampler = flow.nodes.find((one) => one.type === 'KSampler');
  const model = sampler?.inputs?.find((one) => one.name === 'model');
  const into = flow.links.find((one) => one[0] === model?.link);
  if (sampler === undefined || model === undefined || into === undefined) {
    throw new Error('the workflow has no sampler model link');
  }
  const patch = { id: 900, type: 'ModelAttentionBackend', mode: 0 };
  flow.nodes.push({
    ...patch,
    inputs: [
      { name: 'model', link: model.link, type: 'MODEL' } as never,
      { name: 'attention', link: null, widget: { name: 'attention' } } as never,
    ],
    widgets_values: ['comfy kitchen attention'],
  } as never);
  into[3] = patch.id;
  into[4] = 0;
  flow.links.push([900, patch.id, 0, sampler.id, 0, 'MODEL']);
  model.link = 900;
  return JSON.stringify(flow);
}

it('logs what the converter changed to build a template, naming the template and the node', async () => {
  const lines: { data: object; line: string }[] = [];
  const { catalog, pypi } = studio(undefined, (data, line) => lines.push({ data, line }));
  pypi.publish(withNew(shippedRelease('0.2.0'), '0.2.1', withUnlistedBackend));
  await catalog.refreshIfStale();
  expect(lines.filter((one) => 'template' in one.data)).toEqual([
    {
      data: { template: 'image_new_model', node: '900', class: 'ModelAttentionBackend' },
      line: expect.stringContaining('"comfy kitchen attention"') as string,
    },
  ]);
});

it('refreshes at once when the engine’s node list moved, and records the list its rows were built on', async () => {
  const current = { id: 'capture-a', info: whole };
  const { catalog, pypi, store } = studio(() => Promise.resolve(current));
  pypi.publish(shippedRelease('0.2.0'));
  await catalog.refreshIfStale();
  expect((await store.read()).nodeList).toBe('capture-a');
  const first = pypi.calls.length;
  await catalog.refreshIfStale();
  expect(pypi.calls).toHaveLength(first); // the same list, inside the hour: nothing to do

  current.id = 'capture-b'; // an install or a sync wrote another list, with no hour passed
  await catalog.refreshIfStale();
  expect(pypi.calls.length).toBeGreaterThan(first);
  expect((await store.read()).nodeList).toBe('capture-b');
});

it('does not rebuild a fresh store that never named its list', async () => {
  const old = studio();
  old.pypi.publish(shippedRelease('0.2.0'));
  await old.catalog.refreshIfStale(); // built before the list was recorded: no name in the store

  const later = studio(() => Promise.resolve({ id: 'capture-a', info: whole }));
  await later.catalog.refreshIfStale();

  expect(later.pypi.calls).toEqual([]);
  expect((await old.store.read()).nodeList).toBeUndefined();
});

it('offers the sampler names of the list in force, and follows it when the engine moves', async () => {
  const current = { id: 'capture-a', info: whole };
  const { catalog } = studio(() => Promise.resolve(current));
  await catalog.load();
  expect(catalog.sampling()?.sampler).toContain('euler');
  expect(catalog.sampling()?.sampler).not.toContain('brand_new_sampler');

  const moved = structuredClone(whole);
  const required = moved.specs.KSampler?.input.required ?? {};
  required.sampler_name = [['euler', 'brand_new_sampler'], {}];
  current.id = 'capture-b';
  current.info = moved;
  await catalog.refreshIfStale();

  expect(catalog.sampling()?.sampler).toEqual(['euler', 'brand_new_sampler']);
});
