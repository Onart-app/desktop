import { describe, expect, it } from 'vitest';

import { w } from '../i18n/index.ts';
import { fileNeedHint, fitHint } from './fit-words.ts';
import { approxSize } from './format.ts';

describe('fitHint', () => {
  it('words the three tiers and says nothing for an unknown one', () => {
    const { hint } = w().web.shared.lib.fitWords;
    expect([fitHint('full'), fitHint('partial'), fitHint('none'), fitHint('unknown')]).toEqual([
      hint.full,
      hint.partial,
      hint.none,
      undefined,
    ]);
  });
});

describe('fileNeedHint', () => {
  it('says what a file takes and where it loads to, by the fit', () => {
    const { takes } = w().web.shared.lib.fitWords;
    const size = approxSize(9420);
    expect([
      fileNeedHint('full', 9420),
      fileNeedHint('partial', 9420),
      fileNeedHint('none', 9420),
      fileNeedHint('full', undefined),
    ]).toEqual([takes.full(size), takes.partial(size), takes.none(size), undefined]);
  });
});
