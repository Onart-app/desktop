import { w } from '../../shared/i18n/index.ts';

import { voteResultWords } from './vote-view.ts';

import type { AuthorFilter } from './view-store.ts';

/** The two segments of the author filter, left to right: the hand («Мої») and the terminal («Агент»). */
export type AuthorSegment = 'user' | 'agent';

/** The author filter's default: both segments lit, every frame. */
export const DEFAULT_AUTHOR_FILTER: AuthorFilter = 'all';

/**
 * The state after a press on `segment`, a plain toggle: from «both» the pressed one goes out and the other stays; from
 * the other one lit alone a press lights both; a press on the lone lit one keeps it.
 */
export function pressAuthorSegment(state: AuthorFilter, segment: AuthorSegment): AuthorFilter {
  if (state === 'all') {
    return segment === 'user' ? 'agent' : 'user';
  }
  return state === segment ? state : 'all';
}

/** The segment lit alone and the run of both under one background, for `c-segmented` (`model` / `range`). */
export function authorLit(state: AuthorFilter): {
  chosen: AuthorSegment;
  range: readonly [AuthorSegment, AuthorSegment] | undefined;
} {
  return state === 'all'
    ? { chosen: 'user', range: ['user', 'agent'] }
    : { chosen: state, range: undefined };
}

/** The run of segments a press on `segment` would light now, first and last: the hover preview of the filter's background. */
export function pressedAuthorRun(
  state: AuthorFilter,
  segment: AuthorSegment,
): readonly [AuthorSegment, AuthorSegment] {
  const { chosen, range } = authorLit(pressAuthorSegment(state, segment));
  return range ?? [chosen, chosen];
}

/** What each state shows, as a tooltip or a menu row names it: one name for the state wherever it is named. */
export const authorResultWords = (): Readonly<Record<AuthorFilter, string>> => {
  const t = w().web.widgets.cGallery.author;
  return {
    // the same state as the vote filter's «Усі»: every frame, one name for it
    all: voteResultWords().all,
    user: t.onlyLead,
    agent: t.onlyAgent,
  };
};

/** What a press on `segment` shows now, as its tooltip says it: the words of the state `pressAuthorSegment` leads to. */
export function authorSegmentHint(state: AuthorFilter, segment: AuthorSegment): string {
  return authorResultWords()[pressAuthorSegment(state, segment)];
}
