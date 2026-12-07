import { afterEach, describe, expect, it } from 'vitest';

import { makeFalClient } from './fal-client.ts';
import { startFakeFal } from './testing/fake-fal-server.ts';

import type { FakeFal, FakeFalOptions } from './testing/fake-fal-server.ts';

let fal: FakeFal | undefined;
afterEach(async () => {
  await fal?.close();
  fal = undefined;
});

const ENDPOINT = 'fal-ai/flux/dev';

/** A client over a fake fal whose platform API and queue share one port; `key` is what the studio holds. */
const clientOver = async (options: FakeFalOptions, key: string | undefined) => {
  fal = await startFakeFal(options);
  const held = fal;
  const client = makeFalClient({
    baseUrl: held.baseUrl,
    pricingUrl: held.baseUrl,
    key: () => key,
    fetch,
    sleep: () => Promise.resolve(),
  });
  return { client, held };
};

describe("the client's price read", () => {
  it('makes no request at all while no key is stored', async () => {
    const { client, held } = await clientOver({}, undefined);

    const read = await client.prices([ENDPOINT], new AbortController().signal);

    expect(read).toBeUndefined();
    expect(held.requests).toEqual([]);
  });

  it('sends the key to the price list alone and holds the unit the provider names, never assuming one', async () => {
    const { client, held } = await clientOver(
      {
        prices: () => ({
          [ENDPOINT]: { unitPrice: 0.025, unit: 'megapixels' },
          'fal-ai/other': { unitPrice: 0.1, unit: 'seconds' },
        }),
      },
      'fal-test-key',
    );

    const read = await client.prices([ENDPOINT, 'fal-ai/other'], new AbortController().signal);

    expect(read).toEqual({ [ENDPOINT]: { amount: 0.025, unit: 'megapixel', currency: 'USD' } });
    expect(held.requests).toEqual([
      { method: 'GET', path: '/v1/models/pricing', authorization: 'Key fal-test-key' },
    ]);
    expect(held.submits).toEqual([]);
  });

  it('fails the read, never a call, when the provider cannot answer', async () => {
    const { client } = await clientOver({ prices: () => 'fail' }, 'fal-test-key');

    await expect(client.prices([ENDPOINT], new AbortController().signal)).rejects.toMatchObject({
      code: 'PROVIDER_FAILED',
      details: { reason: 'unreachable' },
    });
  });
});
