import { describe, expect, it } from 'vitest';

import { parseReview } from './review.ts';

const good = {
  id: 'toy',
  label: 'Toy',
  short: 'toy',
  template: 't',
  maker: 'M',
  card: 'o/r',
  rank: 3,
  defaultsSource: 'template',
  license: { name: 'MIT', commercial: 'yes' },
  limits: { minSide: 256, maxSide: 2048, multipleOf: 16 },
  advanced: { steps: [1, 20], cfg: [1, 8, 0.5] },
};

describe('parseReview', () => {
  it('accepts a complete review', () => {
    expect(parseReview(good).id).toBe('toy');
  });

  it('names the wrong field of a review that is not complete', () => {
    const wrong: [string, unknown][] = [
      ['id', { ...good, id: '' }],
      ['template', { ...good, template: undefined }],
      ['rank', { ...good, rank: -1 }],
      ['defaultsSource', { ...good, defaultsSource: 'guess' }],
      ['license', { ...good, license: { name: 'MIT' } }],
      ['limits', { ...good, limits: { minSide: 1 } }],
      ['advanced.steps / advanced.cfg', { ...good, advanced: { steps: [1, 2], cfg: [1, 2] } }],
      ['skipSiblings', { ...good, skipSiblings: 'a.safetensors' }],
      ['skipSiblings', { ...good, skipSiblings: [1] }],
      ['the file', null],
    ];
    for (const [field, json] of wrong) {
      expect(() => parseReview(json), field).toThrow(`review.json: ${field} is missing or wrong`);
    }
  });
});
