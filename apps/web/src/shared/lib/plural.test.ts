import { describe, expect, it } from 'vitest';

import { modelCount } from './plural.ts';

describe('modelCount', () => {
  it('counts models in the form the number asks for', () => {
    // the noun's form by the number, whatever the word: three numbers, three forms
    const noun = (n: number): string => modelCount(n).replace(String(n), '').trim();
    expect(new Set([1, 3, 5].map(noun)).size).toBe(3);
    expect([21, 23, 25].map(noun)).toEqual([1, 3, 5].map(noun));
  });
});
