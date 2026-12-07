import { describe, expect, it } from 'vitest';

import { kindOf } from './marks.ts';

describe('kindOf', () => {
  it.each([
    ['image-to-image', 'edit'],
    ['text-to-image', 'image'],
    [undefined, 'image'],
  ] as const)('%s is %s', (tag, kind) => {
    expect(kindOf(tag)).toBe(kind);
  });
});
