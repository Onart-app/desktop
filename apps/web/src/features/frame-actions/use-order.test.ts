import { describe, expect, it } from 'vitest';

import { restoreCalls } from './use-order.ts';

import type { FrameId } from '@onart/contracts';

const list = (...ids: string[]): FrameId[] => ids as FrameId[];
const set = (...ids: string[]): ReadonlySet<FrameId> => new Set(list(...ids));

describe('restoreCalls', () => {
  it('puts a run back right after the frame that stood before it', () => {
    expect(restoreCalls(list('a', 'b', 'c', 'd'), set('b', 'c'))).toEqual([
      { frameIds: ['b', 'c'], after: 'a' },
    ]);
  });

  it('puts a run that began the list back before the frame that stood after it', () => {
    expect(restoreCalls(list('a', 'b', 'c'), set('a'))).toEqual([{ frameIds: ['a'], before: 'b' }]);
  });

  it('makes one call per run of a scattered block, and none for frames the list does not hold', () => {
    expect(restoreCalls(list('a', 'b', 'c', 'd', 'e'), set('b', 'd', 'e', 'z'))).toEqual([
      { frameIds: ['b'], after: 'a' },
      { frameIds: ['d', 'e'], after: 'c' },
    ]);
    expect(restoreCalls(list('a', 'b'), set('a', 'b'))).toEqual([]);
  });
});
