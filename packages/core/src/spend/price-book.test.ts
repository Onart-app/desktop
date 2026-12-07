import { describe, expect, it } from 'vitest';

import { makePriceBook } from './index.ts';
import { PRICE_REFRESH_MS, PRICE_RETRY_MS } from './price-book.ts';

import type { ProviderPrice } from '@onart/contracts';
import type { PriceBookDeps } from './price-book.ts';

const PRICE: ProviderPrice = { amount: 0.025, unit: 'image', currency: 'USD' };

/** A book over a reader that counts its calls: the key in force and the time are the test's to move. */
const setup = (options: { fails?: () => boolean } = {}) => {
  const state = { key: 'key-1' as string | undefined, now: 0, reads: 0 };
  const reader: PriceBookDeps['reader'] = (_provider, endpoints) => {
    state.reads += 1;
    return options.fails?.() === true
      ? Promise.reject(new Error('unreachable'))
      : Promise.resolve(Object.fromEntries(endpoints.map((endpoint) => [endpoint, PRICE])));
  };
  const book = makePriceBook({
    reader,
    endpointsOf: () => ['fal-ai/flux/dev'],
    keyOf: () => state.key,
    clock: { now: () => new Date(state.now) },
  });
  return { book, state };
};

describe('the price book', () => {
  it('reads nothing while no key stands, and holds the price once it is read, for a day', async () => {
    const { book, state } = setup();
    state.key = undefined;
    await book.ensure('fal');
    expect(state.reads).toBe(0);
    expect(book.peek('fal', 'fal-ai/flux/dev')).toBeUndefined();

    state.key = 'key-1';
    await book.ensure('fal');
    await book.ensure('fal');
    expect(state.reads).toBe(1);
    expect(book.peek('fal', 'fal-ai/flux/dev')).toEqual(PRICE);

    state.now += PRICE_REFRESH_MS;
    await book.ensure('fal');
    expect(state.reads).toBe(2);
  });

  it('reads again when the key changes, and forgets the price at once when the key goes', async () => {
    const { book, state } = setup();
    await book.ensure('fal');

    state.key = undefined;
    expect(book.peek('fal', 'fal-ai/flux/dev')).toBeUndefined();
    state.key = 'key-2';
    expect(book.peek('fal', 'fal-ai/flux/dev')).toBeUndefined();
    await book.ensure('fal');

    expect(state.reads).toBe(2);
    expect(book.peek('fal', 'fal-ai/flux/dev')).toEqual(PRICE);
  });

  it('leaves the price unknown when the read fails, and tries again only after the retry time', async () => {
    let failing = true;
    const { book, state } = setup({ fails: () => failing });
    await book.ensure('fal');
    await book.ensure('fal');

    expect(book.peek('fal', 'fal-ai/flux/dev')).toBeUndefined();
    expect(state.reads).toBe(1);

    failing = false;
    state.now += PRICE_RETRY_MS;
    await book.ensure('fal');
    expect(book.peek('fal', 'fal-ai/flux/dev')).toEqual(PRICE);
  });

  it('ends a read under way when it is closed, and keeps its answer out', async () => {
    const { book, state } = setup();
    const reading = book.ensure('fal');

    book.close();
    await reading;

    expect(book.peek('fal', 'fal-ai/flux/dev')).toBeUndefined();
    await book.ensure('fal');
    expect(state.reads).toBe(1);
  });
});
