import { describe, expect, it } from 'vitest';

import { count } from './plural.ts';

const FRAME = { one: 'кадр', few: 'кадри', many: 'кадрів' } as const;

describe('count', () => {
  it('knows the categories Ukrainian has: the forms below cover all four', () => {
    // a category added by a future ICU would have no form: the pin fails first
    expect(new Intl.PluralRules('uk').resolvedOptions().pluralCategories.toSorted()).toEqual([
      'few',
      'many',
      'one',
      'other',
    ]);
  });

  it('picks the Ukrainian form of each number: one, few and many, a fraction taking few', () => {
    const rows: [number, keyof typeof FRAME][] = [
      [0, 'many'],
      [1, 'one'],
      [2, 'few'],
      [5, 'many'],
      [11, 'many'],
      [14, 'many'],
      [21, 'one'],
      [22, 'few'],
      [101, 'one'],
      [111, 'many'],
      [1.5, 'few'],
    ];
    for (const [n, form] of rows) {
      expect(count('uk', n, FRAME), String(n)).toBe(FRAME[form]);
    }
  });

  it('gives English one and other', () => {
    const forms = { one: 'frame', other: 'frames' };
    expect([0, 1, 2, 21].map((n) => count('en', n, forms))).toEqual([
      'frames',
      'frame',
      'frames',
      'frames',
    ]);
  });
});
