import { describe, expect, it } from 'vitest';

import { estimateOf, judgeRequest } from './spend.ts';

import type { ProviderPrice } from '@onart/contracts';

const LISTED = ['1024x1024', '1024x1536', '1536x1024'];
const QUOTED: ProviderPrice = {
  amount: 0.041,
  unit: 'image',
  currency: 'USD',
  sizes: [
    { width: 1024, height: 1024, amount: 0.053 },
    { width: 1024, height: 1536, amount: 0.041 },
    { width: 1536, height: 1024, amount: 0.041 },
  ],
};

describe('the estimate of a frame', () => {
  it('adds the surcharge once and the reference price for each reference the frame sends', () => {
    const price: ProviderPrice = {
      amount: 0.03,
      unit: 'image',
      currency: 'USD',
      surcharge: 0.02,
      reference: 0.07,
    };

    expect(estimateOf(price, [{ width: 1024, height: 1024, refs: [{}, {}] }])).toBe(0.19);
    expect(estimateOf(price, [{ width: 1024, height: 1024 }])).toBe(0.05);
  });

  it('has no known price for an edit with references where the price has no reference amount: refused under a limit, run with none', async () => {
    const price: ProviderPrice = { amount: 0.04, unit: 'image', currency: 'USD' };
    const frame = { width: 1024, height: 1024, refs: [{}, {}] };
    const subject = { model: 'm', remote: { provider: 'openai', endpoint: 'gpt-image-2' } };
    const spend = (limit: number | undefined) => ({
      limit: () => limit,
      spent: () => 0,
      price: () => Promise.resolve(price),
    });
    const drafts = [{ job: frame, cached: undefined }];

    expect(estimateOf(price, [frame])).toBeUndefined();
    await expect(judgeRequest(spend(5), subject, drafts)).rejects.toMatchObject({
      details: { reason: 'price-unknown' },
    });
    await expect(judgeRequest(spend(undefined), subject, drafts)).resolves.toBe(price);
  });

  it('prices a frame off the grid by the box the service draws, not by the size asked', () => {
    const price: ProviderPrice = { amount: 0.04, unit: 'megapixel', currency: 'USD' };
    const draw = { width: 1024, height: 1040 };

    expect(estimateOf(price, [{ width: 1008, height: 1040, draw }])).toBe(0.08);
  });

  it('prices a size the service snaps to a listed, priced one by that size, and a size the service does not list by none', async () => {
    const frame = { width: 1000, height: 1000 };
    expect(estimateOf(QUOTED, [frame], LISTED)).toBe(0.053);
    expect(estimateOf(QUOTED, [frame])).toBeUndefined();

    const subject = (sizes?: string[]) => ({
      model: 'm',
      remote: {
        provider: 'openai',
        endpoint: 'gpt-image-2',
        ...(sizes === undefined ? {} : { sizes }),
      },
    });
    const spend = {
      limit: () => 5,
      spent: () => 0,
      price: () => Promise.resolve(QUOTED),
    };
    const drafts = [{ job: frame, cached: undefined }];
    await expect(judgeRequest(spend, subject(LISTED), drafts)).resolves.toBe(QUOTED);
    await expect(judgeRequest(spend, subject(), drafts)).rejects.toMatchObject({
      details: { reason: 'price-unknown' },
    });
  });
});
