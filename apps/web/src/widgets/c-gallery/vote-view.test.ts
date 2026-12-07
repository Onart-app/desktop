import { describe, expect, it } from 'vitest';

import {
  DEFAULT_VOTE_VIEW,
  hidesVote,
  litSegments,
  pressedRun,
  pressVoteSegment,
  voteFilterOf,
} from './vote-view.ts';

import type { VoteSegment, VoteView } from './vote-view.ts';

const SEGMENTS: readonly VoteSegment[] = ['none', 'like', 'dislike'];

/** Every state with the segments it lights: the seven non-empty subsets of the three buckets. */
const STATES: readonly (readonly [VoteView, readonly VoteSegment[]])[] = [
  ['all', ['none', 'like', 'dislike']],
  ['unvoted', ['none']],
  ['like', ['like']],
  ['dislike', ['dislike']],
  ['not-dislike', ['none', 'like']],
  ['not-like', ['none', 'dislike']],
  ['voted', ['like', 'dislike']],
];

describe('pressVoteSegment', () => {
  it('is a plain toggle: an unlit segment lights, a lit one goes out, no other changes, the only lit one stays', () => {
    for (const [state, lit] of STATES) {
      expect(litSegments(state)).toEqual(lit);
      for (const segment of SEGMENTS) {
        const want = !lit.includes(segment)
          ? SEGMENTS.filter((one) => one === segment || lit.includes(one))
          : lit.length === 1
            ? lit
            : lit.filter((one) => one !== segment);
        expect(litSegments(pressVoteSegment(state, segment))).toEqual(want);
      }
    }
  });

  it('turns the three single segments into the two-segment states and back', () => {
    expect(pressVoteSegment('unvoted', 'dislike')).toBe('not-like');
    expect(pressVoteSegment('not-like', 'none')).toBe('dislike');
    expect(pressVoteSegment('not-like', 'like')).toBe('all');
    expect(pressVoteSegment('like', 'dislike')).toBe('voted');
    expect(pressVoteSegment('all', 'dislike')).toBe('not-dislike');
  });

  it('starts from «Без оцінки» and «Вподобані», and a press on a lit one takes only it out', () => {
    expect(litSegments(DEFAULT_VOTE_VIEW)).toEqual(['none', 'like']);
    expect(pressVoteSegment(DEFAULT_VOTE_VIEW, 'like')).toBe('unvoted');
    expect(pressVoteSegment('unvoted', 'none')).toBe('unvoted');
  });
});

describe('voteFilterOf', () => {
  it('asks for no filter with all three lit and for the studio’s own filter otherwise', () => {
    expect(STATES.map(([state]) => voteFilterOf(state))).toEqual([
      undefined,
      'unvoted',
      'like',
      'dislike',
      'not-dislike',
      'not-like',
      'voted',
    ]);
  });
});

describe('hidesVote', () => {
  it('is true where the vote takes the frame off the list on screen', () => {
    expect(hidesVote('not-dislike', false, 'dislike')).toBe(true);
    expect(hidesVote('not-dislike', false, 'like')).toBe(false);
    expect(hidesVote('unvoted', false, 'like')).toBe(true);
    expect(hidesVote('like', false, null)).toBe(true);
    expect(hidesVote('voted', false, null)).toBe(true);
    expect(hidesVote('all', false, 'dislike')).toBe(false);
  });

  it('is never true in «Обране» and «Кошик», which list every frame', () => {
    for (const [state] of STATES) {
      for (const vote of ['like', 'dislike', null] as const) {
        expect(hidesVote(state, true, vote)).toBe(false);
      }
    }
  });
});

describe('pressedRun', () => {
  it('is what a press would light, for the hover preview', () => {
    expect(pressedRun('unvoted', 'dislike')).toEqual(['none', 'dislike']);
    expect(pressedRun('all', 'like')).toEqual(['none', 'dislike']);
  });
});
