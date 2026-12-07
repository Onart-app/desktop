import { describe, expect, it } from 'vitest';

import { queryTerms } from './frame-query.ts';

const MODELS = [
  { id: 'qwen-image-2-1', label: 'Qwen Image 2.1' },
  { id: 'flux-dev', label: 'Flux Dev' },
];

describe('queryTerms', () => {
  it('cuts the text into folded words, once each, and a blank text has none', () => {
    expect(queryTerms('  Café  cAFÉ  ÉCLAIR ', []).map((term) => term.text)).toEqual([
      'café',
      'éclair',
    ]);
    expect(queryTerms('   ', MODELS)).toEqual([]);
  });

  it('finds the models whose name or id holds the word, whatever its case', () => {
    expect(queryTerms('IMAGE', MODELS)[0]?.models).toEqual(['qwen-image-2-1']);
    expect(queryTerms('dev', MODELS)[0]?.models).toEqual(['flux-dev']);
    expect(queryTerms('cat', MODELS)[0]?.models).toEqual([]);
  });

  it('takes a whole number of digits for a seed, and nothing else', () => {
    expect(queryTerms('1234', [])[0]?.seed).toBe(1234);
    expect(queryTerms('12a', [])[0]).not.toHaveProperty('seed');
    expect(queryTerms('12345678901', [])[0]).not.toHaveProperty('seed');
  });
});
