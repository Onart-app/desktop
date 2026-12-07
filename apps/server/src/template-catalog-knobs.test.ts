import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TEMPLATE_ENTRIES, TEMPLATE_OBJECT_INFO } from '@onart/comfy-template';
import { makeEntryStore } from '@onart/infra';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { makeTemplateCatalog } from './template-catalog.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'server-template-knobs-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

describe('a stored entry at a start', () => {
  it('has its knobs read over the whole node list, as a refresh does', async () => {
    const stored = TEMPLATE_ENTRIES[0];
    if (stored === undefined) {
      throw new Error('no entry');
    }
    const store = makeEntryStore({ dir: join(dir, 'catalog') });
    const entry = {
      ...stored,
      graph: {
        ...stored.graph,
        '9000': { class_type: 'OnlyInTheWholeList', inputs: { amount: 2 } },
      },
    };
    await store.commit({ entries: [entry], unbuilt: [] }, () => true);
    const offline = () => Promise.reject(new Error('offline'));
    const restarted = makeTemplateCatalog({
      seed: [],
      postprocess: [],
      fixture: TEMPLATE_OBJECT_INFO,
      door: {
        source: offline,
        lookup: offline,
        search: offline,
        store,
        thumb: () => Promise.resolve(undefined),
      },
      nodeList: () =>
        Promise.resolve({
          id: 'whole',
          info: {
            ...TEMPLATE_OBJECT_INFO,
            specs: {
              ...TEMPLATE_OBJECT_INFO.specs,
              OnlyInTheWholeList: { input: { required: { amount: ['INT', {}] } }, output: [] },
            },
          },
        }),
      log: { info: () => undefined, warn: () => undefined } as never,
    });
    await restarted.load();
    const manifest = restarted.adapters()[0]?.manifest;
    expect(manifest?.knobs?.amount).toMatchObject({ kind: 'number', default: 2 });
  });
});
