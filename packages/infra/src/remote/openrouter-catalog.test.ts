import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { frameEstimate } from '@onart/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { CATALOG_REFRESH_MS, makeOpenRouterCatalog } from './openrouter-catalog.ts';
import { makeOpenRouterClient } from './openrouter-client.ts';
import {
  REAL_FAKE_OPENROUTER_MODELS,
  startFakeOpenRouter,
} from './testing/fake-openrouter-server.ts';

import type { FakeOpenRouter, FakeOpenRouterOptions } from './testing/fake-openrouter-server.ts';

let dir: string;
let fake: FakeOpenRouter | undefined;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'infra-openrouter-'));
});
afterEach(async () => {
  await fake?.close();
  fake = undefined;
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
});

/** A catalog over a fake OpenRouter, a key the test changes and a clock it moves; the file is the test's folder's. */
const catalogOver = async (options: FakeOpenRouterOptions = {}) => {
  fake = await startFakeOpenRouter(options);
  const held = fake;
  const state = { key: held.key as string | undefined, now: 1_000 };
  const make = () =>
    makeOpenRouterCatalog({
      client: makeOpenRouterClient({
        baseUrl: held.baseUrl,
        key: () => state.key,
        fetch,
        sleep: () => Promise.resolve(),
      }),
      file: join(dir, 'openrouter', 'models.json'),
      key: () => state.key,
      now: () => state.now,
    });
  return { held, state, make, catalog: make() };
};

const signal = new AbortController().signal;

describe('the catalog of OpenRouter’s image models', () => {
  it('keeps the models a request can fill and an endpoint bills per picture or per megapixel, with the controls their parameters offer', async () => {
    const { catalog } = await catalogOver();

    await catalog.ensure(signal);

    expect(catalog.models()).toEqual([
      {
        id: 'black-forest-labs/flux.2-pro',
        name: 'FLUX.2 Pro',
        aspects: ['1:1', '16:9', '9:16'],
        size: { field: 'resolution', values: ['1K', '2K'] },
        seed: true,
        price: { amount: 0.03, unit: 'megapixel', currency: 'USD' },
      },
      {
        id: 'bytedance-seed/seedream-5-0-pro',
        name: 'Seedream 5.0 Pro',
        seed: false,
        price: { amount: 0.003, unit: 'image', currency: 'USD' },
      },
    ]);
  });

  it('reads a model’s references and the price of each resolution tier, its surcharge and its reference price, and prices no size above its largest tier', async () => {
    const fee = {
      id: 'acme/flat-fee',
      name: 'Flat fee',
      pricing: [
        { billable: 'output_image', unit: 'image', cost_usd: 0.01 },
        { billable: 'output_image', unit: 'request', cost_usd: 0.005 },
      ],
    } as const;
    const { catalog } = await catalogOver({ models: () => [...REAL_FAKE_OPENROUTER_MODELS, fee] });

    await catalog.ensure(signal);

    const [flux, krea, flat] = catalog.models();
    expect(krea).toMatchObject({
      id: 'krea/k3-edit',
      references: { min: 1, max: 8 },
      price: { reference: 0.07 },
    });
    // a surcharge that names a feature (`high_thinking_surcharge`) stays out; one with no variant counts once a frame
    expect(krea?.price.surcharge).toBeUndefined();
    expect(flat?.price.surcharge).toBe(0.005);
    const priced = (model: typeof flux, side: number) =>
      model?.price === undefined
        ? undefined
        : frameEstimate(model.price, { width: side, height: side });
    expect(priced(flux, 768)).toBe(0.041);
    expect(priced(flux, 1000)).toBe(0.048);
    expect(priced(flux, 4096)).toBe(0.607);
    expect(priced(flux, 4112)).toBeUndefined();
    expect(priced(krea, 1024)).toBe(0.03);
    expect(priced(krea, 2048)).toBe(0.06);
  });

  it('reads the list once a day and again on a key change, makes no request with no key, and keeps the list for the next start', async () => {
    const { held, state, make, catalog } = await catalogOver();
    const reads = () => held.requests.filter((request) => request.path.endsWith('/models')).length;

    state.key = undefined;
    await catalog.ensure(signal);
    expect(held.requests).toEqual([]);

    state.key = held.key;
    await catalog.ensure(signal);
    await catalog.ensure(signal);
    expect(reads()).toBe(1);

    const restarted = make();
    await restarted.ensure(signal);
    expect(reads()).toBe(1);
    expect(restarted.models()).toHaveLength(2);
    expect(readFileSync(join(dir, 'openrouter', 'models.json'), 'utf8')).not.toContain(held.key);

    state.now += CATALOG_REFRESH_MS;
    await restarted.ensure(signal);
    expect(reads()).toBe(2);

    state.key = 'another-key';
    expect(restarted.models()).toEqual([]);
  });

  it('keeps the last list while the provider is away, and none for a key the provider refuses', async () => {
    let away = false;
    const { state, catalog } = await catalogOver({ failList: () => away });
    await catalog.ensure(signal);

    away = true;
    state.now += CATALOG_REFRESH_MS;
    await catalog.ensure(signal);
    expect(catalog.models()).toHaveLength(2);

    state.key = 'a-key-the-provider-refuses';
    await expect(catalog.ensure(signal)).rejects.toMatchObject({
      code: 'PROVIDER_FAILED',
      details: { provider: 'openrouter', reason: 'auth' },
    });
    expect(catalog.models()).toEqual([]);
  });
});
