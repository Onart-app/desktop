import { describe, expect, it } from 'vitest';

import { rewrite } from './spacing-baseline.ts';

describe('rewriting the spacing baseline', () => {
  it('only shrinks: lower counts are taken, zeros leave, a new or higher file is refused', () => {
    const old = { 'a.vue': 3, 'b.vue': 2, 'c.vue': 1 };
    expect(rewrite(old, { 'a.vue': 1, 'b.vue': 0, 'c.vue': 1 })).toEqual({
      next: { 'a.vue': 1, 'c.vue': 1 },
      refused: [],
      lowered: ['a.vue', 'b.vue'],
    });
    expect(rewrite(old, { 'a.vue': 4, 'd.vue': 1 }).refused).toEqual(['a.vue', 'd.vue']);
  });

  it('takes today’s counts when there is no baseline yet', () => {
    expect(rewrite(undefined, { 'a.vue': 2, 'b.vue': 0 })).toEqual({
      next: { 'a.vue': 2 },
      refused: [],
      lowered: [],
    });
  });
});
