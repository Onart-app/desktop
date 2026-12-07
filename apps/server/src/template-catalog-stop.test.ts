import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TEMPLATE_ENTRIES, TEMPLATE_OBJECT_INFO } from '@onart/comfy-template';
import { makeEntryStore, makeTemplateIndexSource } from '@onart/infra';
import { makeFakePypi } from '@onart/infra/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { bundledNodeList } from './engine-node-list.ts';
import { makeTemplateCatalog } from './template-catalog.ts';
import { openStopRig } from './testing/stop-rig.ts';
import { fakeHub, shippedRelease } from './testing/template-index.ts';

import type { EntryStore } from '@onart/core';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'server-template-stop-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('the catalog of templates in a stopping studio', () => {
  it('a studio that stops while a refresh is under way closes its database, stores nothing and publishes nothing after it', async () => {
    const rig = await openStopRig();
    try {
      const pypi = makeFakePypi();
      pypi.publish(shippedRelease('0.2.0'));
      const hub = fakeHub();
      const real = makeEntryStore({ dir: join(dir, 'catalog') });
      let release = (): void => undefined;
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      let started = (): void => undefined;
      const reading = new Promise<void>((resolve) => {
        started = resolve;
      });
      let storedAfterStop = 0;
      const store: EntryStore = {
        read: async () => {
          started();
          await held; // the refresh is held in its first look at the store
          return real.read();
        },
        commit: (catalog, keep) => {
          if (rig.stopping.aborted) {
            storedAfterStop += 1;
          }
          return real.commit(catalog, keep);
        },
      };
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
        },
        nodeList: bundledNodeList,
        log: { info: () => undefined, warn: () => undefined } as never,
        onChanged: () => {
          rig.bus.publish({ type: 'models.catalog-changed', data: {} });
        },
        stopping: rig.stopping,
      });

      const refreshing = catalog.refreshIfStale();
      await reading;
      rig.stop();
      release();
      await refreshing;
      await catalog.refreshIfStale(); // asked after the stop: starts nothing

      expect(await rig.settled()).toEqual([]);
      expect(rig.publishedAfterStop()).toBe(0);
      expect(storedAfterStop).toBe(0);
    } finally {
      await rig.dispose();
    }
  });
});
