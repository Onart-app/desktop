import { CREDIT_STATES } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { creditWords } from '../../shared/lib/index.ts';
import { costViewOf, moneyText, priceMeta } from './cost-view.ts';

import type { CostFacts } from './cost-view.ts';

const PER_MEGAPIXEL = { amount: 0.025, unit: 'megapixel', currency: 'USD' } as const;
const PER_IMAGE = { amount: 0.025, unit: 'image', currency: 'USD' } as const;
const SQUARE_2048 = { width: 2048, height: 2048 };

const facts = (over: Partial<CostFacts> = {}): CostFacts => ({
  price: PER_MEGAPIXEL,
  frame: SQUARE_2048,
  count: 1,
  cloud: { spent: 0 },
  ...over,
});

describe('what a request on another server costs', () => {
  it('prices a 2048 px frame at a megapixel price as four units, and the request as its frames', () => {
    expect(costViewOf(true, facts())).toMatchObject({ each: 0.1, total: 0.1, aside: '≈ $0.10' });
    expect(costViewOf(true, facts({ count: 3 }))).toMatchObject({ each: 0.1, total: 0.3 });
  });

  it('says nothing of a local model, and no sum while the price or the frame is unknown', () => {
    expect(costViewOf(false, facts())).toBeNull();
    expect(costViewOf(true, facts({ price: undefined }))).toMatchObject({
      aside: '',
      total: undefined,
    });
    expect(costViewOf(true, facts({ frame: undefined }))).toMatchObject({ aside: '' });
  });

  it('stands in no state without a limit, in `limit-reached` past what is left, and `price-unknown` when it cannot judge', () => {
    expect(costViewOf(true, facts({ price: PER_IMAGE }))?.state).toBeNull();
    const limited = { limit: 1, spent: 0.95, left: 0.05 };
    expect(
      costViewOf(true, facts({ price: PER_IMAGE, count: 2, cloud: limited }))?.state,
    ).toBeNull();
    expect(costViewOf(true, facts({ price: PER_IMAGE, count: 3, cloud: limited }))?.state).toBe(
      'limit-reached',
    );
    expect(costViewOf(true, facts({ price: undefined, cloud: limited }))?.state).toBe(
      'price-unknown',
    );
    expect(
      costViewOf(true, facts({ price: undefined, cloud: limited, quoted: true }))?.state,
    ).toBeNull();
  });

  it('writes its digits the way a price is read: whole dollars bare, cents to two places, fractions of a cent to three', () => {
    expect([10, 1.2, 0.1, 0.025, 0.05].map(moneyText)).toEqual([
      '10',
      '1.20',
      '0.10',
      '0.025',
      '0.05',
    ]);
    expect(priceMeta(PER_MEGAPIXEL)).toContain('0.025');
    expect(priceMeta(undefined)).toBeUndefined();
  });

  it('has words for every state of credit and limits', () => {
    for (const state of CREDIT_STATES) {
      expect(creditWords(state).row, state).not.toBe('');
      expect(creditWords(state).text, state).not.toBe('');
    }
  });
});
