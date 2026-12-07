import { describe, expect, it } from 'vitest';

import { liveId, replaceId } from './act-ids.ts';

describe('the history id map', () => {
  it('follows an id through every re-save and leaves an unknown one alone', () => {
    expect(liveId('a-never')).toBe('a-never');
    replaceId('a-1', 'a-2');
    expect(liveId('a-1')).toBe('a-2');
    // the row that made the first save asks again after the second: the chain moves on from where it ended
    replaceId('a-1', 'a-3');
    expect(liveId('a-1')).toBe('a-3');
    expect(liveId('a-2')).toBe('a-3');
  });

  it('ignores a re-save as the same id', () => {
    replaceId('b-1', 'b-1');
    expect(liveId('b-1')).toBe('b-1');
  });
});
