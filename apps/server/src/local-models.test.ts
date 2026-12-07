import { LOCAL_READ_REV } from '@onart/contracts';
import { TEMPLATE_ENTRIES } from '@onart/comfy-template';
import { withSignature } from '@onart/core';
import { makeFixedClock, makeMemoryEventBus } from '@onart/core/testing';
import { describe, expect, it } from 'vitest';

import { buildLocalModels, familyContextOf } from './local-models.ts';

import type { StoredLocalFile } from '@onart/contracts';
import type { LocalModelFiles, LocalModelStore } from '@onart/core';

// A GGUF file of his own opens when the engine's node list has the pack, and reads «Потрібне оновлення рушія» with no flag.

const SIGNATURE = { exact: 'a'.repeat(64), names: 'b'.repeat(64) };
const ENTRIES = TEMPLATE_ENTRIES.map((entry) =>
  entry.manifest.id === 'flux1-dev' ? withSignature(entry, SIGNATURE) : entry,
);
const FILE: StoredLocalFile = {
  root: 'A',
  place: 'diffusion_models',
  file: 'flux-Q4_K_M.gguf',
  path: 'A/diffusion_models/flux-Q4_K_M.gguf',
  bytes: 5,
  mtimeMs: 1,
  read: { kind: 'gguf', shape: 'bare', signature: SIGNATURE, rev: LOCAL_READ_REV },
  sha256: 'c'.repeat(64),
};

const NO_FILES: LocalModelFiles = {
  list: () => Promise.resolve([]),
  header: () => Promise.resolve(undefined),
  head: () => Promise.resolve(new Uint8Array()),
  hash: () => Promise.resolve('d'.repeat(64)),
};
const STORE: LocalModelStore = {
  read: () => Promise.resolve([FILE]),
  write: () => Promise.resolve(),
};

const modelsOver = async (gguf?: () => boolean) => {
  const models = buildLocalModels({
    dataDir: 'unused',
    templates: { entries: () => ENTRIES, unbuilt: () => [] },
    bus: makeMemoryEventBus(makeFixedClock('2026-01-01T00:00:00Z')),
    log: { warn: () => undefined },
    overrides: { files: NO_FILES, store: STORE },
    ...(gguf === undefined ? {} : { gguf }),
  });
  await models.load();
  return models;
};

describe('a GGUF file of his own', () => {
  it('reads as a model that runs once the flag is true, and as an engine update before it and with no flag at all', async () => {
    let pack = false;
    const live = await modelsOver(() => pack);
    const unwired = await modelsOver();
    for (const models of [live, unwired]) {
      expect(models.adapters()).toEqual([]);
      expect(models.rows()).toMatchObject([{ cause: { code: 'engine-update' } }]);
    }
    pack = true;
    expect(live.adapters()).toHaveLength(1);
    expect(live.rows()).toEqual([]);
    expect(unwired.adapters()).toEqual([]);
  });

  it('reaches the family context the hub judges against, read live', () => {
    let pack = false;
    const read = familyContextOf(undefined, () => pack);
    expect(read().gguf).toBe(false);
    pack = true;
    expect(read().gguf).toBe(true);
    expect(familyContextOf(undefined)()).not.toHaveProperty('gguf');
  });
});
