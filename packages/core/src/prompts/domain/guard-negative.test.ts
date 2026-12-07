import { describe, expect, it } from 'vitest';

import { guardNegative } from './guard-negative.ts';

describe('guardNegative', () => {
  it('drops an item the model added that the positive shows, as whole words', () => {
    const positive =
      'A red fox sits in fresh snow under a bright full moon at night, dark pine trees behind.';
    expect(
      guardNegative('blurry, watermark, night, moon, daytime', positive, 'blurry, watermark'),
    ).toBe('blurry, watermark, daytime');
    // "trees" is shown; "blurred" in the positive is not the item "blurry"
    expect(guardNegative('trees, blurry, sun', `${positive} The background is blurred.`)).toBe(
      'blurry, sun',
    );
  });

  it('keeps every item of the user`s own negative, even one the positive names', () => {
    expect(guardNegative('collar, extra fingers', 'A cat without a collar.', 'Collar')).toBe(
      'collar, extra fingers',
    );
  });

  it('keeps a phrase whose words appear only apart, and tidies the list', () => {
    expect(
      guardNegative(' extra fingers ,\nwarped text,, ', 'Her fingers hold a card with text.'),
    ).toBe('extra fingers, warped text');
  });
});
