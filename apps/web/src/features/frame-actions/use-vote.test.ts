import { describe, expect, it } from 'vitest';

import type { FrameId } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';
import { framesWord } from '../../shared/lib/index.ts';
import { fakeId } from '../../testing/fake-ids.ts';
import { hiddenText, nextVote, votesToRestore } from './use-vote.ts';

const [a, b, c] = [1, 2, 3].map((n) => fakeId('frm', n) as FrameId) as [FrameId, FrameId, FrameId];

describe('nextVote', () => {
  it('puts the vote on frames that lack it, and takes it off frames that all have it', () => {
    expect(nextVote('like', [undefined])).toBe('like');
    expect(nextVote('like', ['like'])).toBeNull();
    expect(nextVote('dislike', ['like'])).toBe('dislike');
  });

  it('sets the vote on a mixed selection, and clears it only when every frame has it', () => {
    expect(nextVote('like', ['like', undefined])).toBe('like');
    expect(nextVote('like', ['like', 'like'])).toBeNull();
    expect(nextVote('dislike', ['dislike', 'like'])).toBe('dislike');
  });
});

describe('votesToRestore', () => {
  it('groups the frames by the vote they had, none included, in order of first appearance', () => {
    expect(
      votesToRestore([
        [a, 'like'],
        [b, undefined],
        [c, 'like'],
      ]),
    ).toEqual([
      { vote: 'like', ids: [a, c] },
      { vote: null, ids: [b] },
    ]);
  });
});

describe('hiddenText', () => {
  it('says how many frames went, in a few words', () => {
    for (const n of [1, 3, 5]) {
      expect(hiddenText(n)).toBe(w().web.features.frameActions.hidden(framesWord(n)));
    }
  });
});
