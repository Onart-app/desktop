import { MAX_FRAMES_PER_CALL } from '@onart/contracts';
import { describe, expect, it } from 'vitest';

import { chunks } from './chunks.ts';

describe('chunks', () => {
  it('splits a selection into calls of the most the studio takes, in order, and sends none for none', () => {
    const ids = Array.from({ length: MAX_FRAMES_PER_CALL * 2 + 3 }, (_, i) => i);
    const parts = chunks(ids);
    expect(parts.map((part) => part.length)).toEqual([MAX_FRAMES_PER_CALL, MAX_FRAMES_PER_CALL, 3]);
    expect(parts.flat()).toEqual(ids);
    expect(chunks([])).toEqual([]);
  });
});
