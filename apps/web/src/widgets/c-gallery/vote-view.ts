import { passesVote, VOTE_FILTER_BUCKETS } from '@onart/contracts';

import { w } from '../../shared/i18n/index.ts';

import type { Vote, VoteBucket, VoteFilter } from '@onart/contracts';

/**
 * What the vote filter shows: any non-empty set of the three buckets «Без оцінки · Вподобані · Дизлайкнуті», each lit
 * segment adding its frames. All three lit is `all`: every frame; any other set is the `frames.list` vote filter that
 * lists exactly those buckets (`VoteFilter`), the default `not-dislike` among them.
 */
export type VoteView = 'all' | VoteFilter;

/** The three segments of the filter, left to right: «Без оцінки · Вподобані · Дизлайкнуті» (the buckets a frame falls into). */
export type VoteSegment = VoteBucket;

const SEGMENTS: readonly VoteSegment[] = ['none', 'like', 'dislike'];

/** The vote filter's default: «Без оцінки» and «Вподобані» lit, «Дизлайкнуті» out, so a fresh view hides disliked frames. */
export const DEFAULT_VOTE_VIEW: VoteView = 'not-dislike';

/** Whether `state` hides no frame that the default shows: the default itself, or every frame. */
export function showsDefaultFrames(state: VoteView): boolean {
  return state === DEFAULT_VOTE_VIEW || state === 'all';
}

/** Whether `state` hides some frame of the project: any state but `all`, the default among them. */
export function hidesFrames(state: VoteView): boolean {
  return state !== 'all';
}

/** The segments `state` lights together, left to right. */
export function litSegments(state: VoteView): readonly VoteSegment[] {
  return state === 'all' ? SEGMENTS : VOTE_FILTER_BUCKETS[state];
}

/** The state that lights exactly `lit` (any non-empty set of segments, in any order). */
function viewOfSegments(lit: readonly VoteSegment[]): VoteView {
  const set = SEGMENTS.filter((segment) => lit.includes(segment));
  if (set.length === SEGMENTS.length) {
    return 'all';
  }
  const found = (Object.keys(VOTE_FILTER_BUCKETS) as VoteFilter[]).find((filter) => {
    const buckets = VOTE_FILTER_BUCKETS[filter];
    return buckets.length === set.length && buckets.every((bucket, i) => bucket === set[i]);
  });
  return found ?? 'all';
}

/**
 * The state after a press on `segment`, a plain toggle: an unlit segment lights, a lit one goes out, no other
 * segment changes; the only lit segment stays.
 */
export function pressVoteSegment(state: VoteView, segment: VoteSegment): VoteView {
  const lit = litSegments(state);
  if (!lit.includes(segment)) {
    return viewOfSegments([...lit, segment]);
  }
  return lit.length === 1 ? state : viewOfSegments(lit.filter((one) => one !== segment));
}

/** The `frames.list` vote filter (and the grouped gallery's) a state asks for: none for «Усі», all three lit. */
export function voteFilterOf(state: VoteView): VoteFilter | undefined {
  return state === 'all' ? undefined : state;
}

/**
 * The vote filter of the list a view really asks for: `state`'s own in a project; «Обране» and «Кошик» (`aside`) list every
 * frame, whatever its vote, so a choice made in a project never reaches them.
 */
export function listedVote(state: VoteView, aside: boolean): VoteFilter | undefined {
  return aside ? undefined : voteFilterOf(state);
}

/**
 * Whether the list on screen takes a frame off it once it carries `vote` (`null`: the vote cleared): the case where a vote
 * says «сховано». Never in `aside`, «Обране» or «Кошик», which list every frame.
 */
export function hidesVote(state: VoteView, aside: boolean, vote: Vote | null): boolean {
  return !passesVote(vote ?? undefined, listedVote(state, aside));
}

/** The segments a press on `segment` would light now: the hover preview of the filter's background. */
export function pressedRun(state: VoteView, segment: VoteSegment): readonly VoteSegment[] {
  return litSegments(pressVoteSegment(state, segment));
}

/** What each state shows, as a tooltip or a menu row names it: one name for the state wherever it is named. */
export const voteResultWords = (): Readonly<Record<VoteView, string>> => {
  const t = w().web.widgets.cGallery.vote.result;
  return {
    all: t.all,
    unvoted: t.unvoted,
    like: t.like,
    dislike: t.dislike,
    'not-dislike': t.notDislike,
    'not-like': t.notLike,
    voted: t.voted,
  };
};

/** What a press on `segment` shows now, as its tooltip says it: the words of the state `pressVoteSegment` leads to. */
export function voteSegmentHint(state: VoteView, segment: VoteSegment): string {
  return voteResultWords()[pressVoteSegment(state, segment)];
}
