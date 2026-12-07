import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { TEMPLATE_ENTRIES, TEMPLATE_OBJECT_INFO } from '@onart/comfy-template';
import { makeEntryStore } from '@onart/infra';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { TEMPLATE_STALE_MS, makeTemplateCatalog } from './template-catalog.ts';

import type { TemplateCatalog } from './template-catalog.ts';

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'server-template-match-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

const MODEL = 'flux1-dev';

/** The header of a made-up diffusion file: four numbered blocks, the attention 32 wide. */
const diffusionHeader = (): Record<string, unknown> =>
  Object.fromEntries(
    [0, 1, 2, 3].map((block) => [
      `transformer_blocks.${String(block)}.attn.to_q.weight`,
      { dtype: 'BF16', shape: [32, 32], data_offsets: [0, 0] },
    ]),
  );

/** A catalog over a store in the temp folder, whose model file reads as `header` (`undefined`: not on this PC). */
const catalogOf = (header: unknown): TemplateCatalog => {
  const catalog = makeTemplateCatalog({
    seed: TEMPLATE_ENTRIES,
    postprocess: [],
    fixture: TEMPLATE_OBJECT_INFO,
    door: {
      source: () => Promise.reject(new Error('offline')),
      lookup: () => Promise.reject(new Error('offline')),
      search: () => Promise.reject(new Error('offline')),
      store: makeEntryStore({ dir: join(dir, 'catalog') }),
      thumb: () => Promise.resolve(undefined),
    },
    log: { info: () => undefined, warn: () => undefined } as never,
  });
  catalog.bindHeaders((manifest, role) =>
    Promise.resolve(manifest.id === MODEL && role === 'diffusion' ? header : undefined),
  );
  return catalog;
};

const matchOf = (catalog: TemplateCatalog) =>
  catalog.adapters().find((adapter) => adapter.manifest.id === MODEL)?.manifest.loras?.match;

describe('the LoRA block read from a model’s own file', () => {
  it('replaces the generic block once the file is here, and is kept for the next start', async () => {
    const catalog = catalogOf(diffusionHeader());
    expect(matchOf(catalog)?.generic).toBe(true);

    await catalog.load();
    await catalog.learnMatches();

    expect(matchOf(catalog)).toMatchObject({ derived: true, blocks: 4, inDim: { dim: 32 } });
    const restarted = catalogOf(undefined);
    await restarted.load();
    expect(matchOf(restarted)).toMatchObject({ derived: true, blocks: 4 });
  });

  it('keeps the generic block while the file is not here or has no readable header', async () => {
    for (const header of [undefined, { 'proj.weight': { dtype: 'F16', shape: [4, 4] } }]) {
      const catalog = catalogOf(header);

      await catalog.load();
      await catalog.learnMatches();

      expect(matchOf(catalog)?.generic).toBe(true);
    }
  });

  it('keeps what the store holds besides the blocks, and writes nothing before the store was read', async () => {
    const store = makeEntryStore({ dir: join(dir, 'catalog') });
    await store.commit(
      { entries: TEMPLATE_ENTRIES, unbuilt: [], withdrawn: ['sdxl-base'], nodeList: 'list-1' },
      () => true,
    );
    const early = catalogOf(diffusionHeader());

    await early.learnMatches();

    expect((await store.read()).matches).toBeUndefined();
    await early.load();
    await early.learnMatches();
    const after = await store.read();
    expect(after.matches).toBeDefined();
    expect(after).toMatchObject({ withdrawn: ['sdxl-base'], nodeList: 'list-1' });
  });

  it('does not postpone the refresh the last build made due', async () => {
    const store = makeEntryStore({ dir: join(dir, 'catalog') });
    const built = Date.now() - 2 * TEMPLATE_STALE_MS;
    await store.commit({ entries: TEMPLATE_ENTRIES, unbuilt: [], at: built }, () => true);
    let asked = 0;
    const catalog = makeTemplateCatalog({
      seed: TEMPLATE_ENTRIES,
      postprocess: [],
      fixture: TEMPLATE_OBJECT_INFO,
      door: {
        source: () => {
          asked += 1;
          return Promise.reject(new Error('offline'));
        },
        lookup: () => Promise.reject(new Error('offline')),
        search: () => Promise.reject(new Error('offline')),
        store,
        thumb: () => Promise.resolve(undefined),
      },
      log: { info: () => undefined, warn: () => undefined } as never,
    });
    catalog.bindHeaders((manifest, role) =>
      Promise.resolve(
        manifest.id === MODEL && role === 'diffusion' ? diffusionHeader() : undefined,
      ),
    );
    await catalog.load();

    await catalog.learnMatches();

    const after = await store.read();
    expect(after.matches).toBeDefined();
    expect(after.at).toBe(built);
    await catalog.refreshIfStale();
    expect(asked).toBe(1);
  });
});
