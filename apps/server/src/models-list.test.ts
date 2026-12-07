import { makeAdapterRegistry } from '@onart/core';
import { stubAdapter } from '@onart/stub';
import { describe, expect, it } from 'vitest';

import { buildListModels } from './models-list.ts';

import type { Manifest } from '@onart/contracts';
import type { EngineLatent } from '@onart/core';

/** The stub's manifest with a preview-decoder hint (`catalog` is only read for it here). */
const hinted = (hint: string): Manifest =>
  ({
    ...stubAdapter.manifest,
    catalog: { previewDecoder: hint },
  }) as unknown as Manifest;

const list = (manifest: Manifest, facts: Record<string, EngineLatent>) =>
  buildListModels({
    adapters: makeAdapterRegistry([{ ...stubAdapter, manifest }]),
    presence: () => Promise.resolve([]),
    chosenVariants: () => ({}),
    latestUserModel: () => undefined,
    decoderFacts: { of: (file) => facts[file] },
  })();

describe('models.list and the preview decoder', () => {
  it('says the manifest’s hint before any load, and nothing for a model that is unknown', async () => {
    const [byHint] = await list(hinted('taesdxl_decoder'), {});
    expect(byHint?.previewDecoder).toEqual({ name: 'taesdxl_decoder', from: 'hint' });

    const none = await list(stubAdapter.manifest, {});
    expect(none[0]).not.toHaveProperty('previewDecoder'); // unknown: neither a fact nor a hint
  });
});
