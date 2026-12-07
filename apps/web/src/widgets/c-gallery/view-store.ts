import { defineStore } from 'pinia';
import { ref, watch } from 'vue';

import { clamp } from '../../shared/lib/index.ts';

import { DEFAULT_VOTE_VIEW } from './vote-view.ts';

import type { RevealRequest } from './reveal-frame.ts';
import type { VoteView } from './vote-view.ts';

/** The tile-size slider: the target row height in px, from the smallest grid to the largest; the rows take as many frames as bring their height nearest it (`layoutFlow`). */
export const ROW_MIN = 120;
export const ROW_MAX = 720;
export const ROW_STEP = 8;
/** The slider's middle: a fresh gallery shows medium tiles. */
export const ROW_DEFAULT = (ROW_MIN + ROW_MAX) / 2;
/** The earlier default: the app wrote it with any other change of the view, so a stored one is no choice of the user's. */
const EARLIER_ROW_DEFAULT = 200;
/** A tap of «+» or «−» (the key or the toolbar button) moves the row height by at least this many px (`nextRowHeight`). */
export const ROW_KEY_STEP = 24;

/** Whose frames the gallery shows: every frame (both segments lit), the user's own («Мої», the hand), or the agents' («Агент», the terminal). */
export type AuthorFilter = 'all' | 'user' | 'agent';

const STORAGE_KEY = 'onart.gallery';

interface Saved {
  rowHeight: number | undefined;
  grouped: boolean | undefined;
  filter: VoteView | undefined;
  author: AuthorFilter | undefined;
}

/** The vote views worth coming back to: «Дизлайкнуті» alone is a place to visit, never one to return to. */
const REMEMBERED_FILTERS: readonly VoteView[] = [
  'all',
  'unvoted',
  'like',
  'not-dislike',
  'not-like',
  'voted',
];

/** What a stored vote view reads as when that is not its own name: «Лише вибрані» is «Вподобані»; `all-like` is an earlier name of the unvoted and the liked. */
const EARLIER_FILTERS: Readonly<Record<string, VoteView>> = {
  starred: 'like',
  'all-like': 'not-dislike',
};

/** What a vote view is stored as when that is not its own name: the disliked alone is not remembered, the default stands in its place. */
const STORED_FILTERS: Readonly<Partial<Record<VoteView, string>>> = {
  dislike: DEFAULT_VOTE_VIEW,
};

/** `value` when it is one of `allowed`, else undefined. */
function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return allowed.find((item) => item === value);
}

/** What an earlier visit left behind, read field by field; anything missing, unreadable or of the wrong type is undefined. */
function load(): Saved {
  let raw: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    raw = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    // blocked or damaged storage: start from the defaults
  }
  return {
    rowHeight:
      typeof raw.rowHeight === 'number' && raw.rowHeight !== EARLIER_ROW_DEFAULT
        ? raw.rowHeight
        : undefined,
    grouped: typeof raw.grouped === 'boolean' ? raw.grouped : undefined,
    filter: oneOf(EARLIER_FILTERS[String(raw.filter)] ?? raw.filter, REMEMBERED_FILTERS),
    // an earlier visit stored the user's side as `lead`
    author: oneOf(raw.author === 'lead' ? 'user' : raw.author, ['all', 'user', 'agent']),
  };
}

/**
 * How the user likes the gallery: the row height (the tile-size slider), whether frames are grouped by
 * request, the vote filter «Без оцінки · Вподобані · Дизлайкнуті», any set of the three (`VoteView`; the disliked alone is not remembered) and the author filter (the hand «Мої» and the terminal «Агент», `AuthorFilter`). UI state, remembered in `localStorage` as a convenience
 * (the gallery works without it).
 */
export const useGalleryView = defineStore('gallery-view', () => {
  const saved = load();
  const rowHeight = ref(clamp(saved.rowHeight ?? ROW_DEFAULT, ROW_MIN, ROW_MAX));
  const grouped = ref(saved.grouped ?? false);
  const filter = ref<VoteView>(saved.filter ?? DEFAULT_VOTE_VIEW);
  const author = ref<AuthorFilter>(saved.author ?? 'all');
  /** The note the gallery should scroll to and pulse once it is in the flow (the toast «Показати»); not remembered. */
  const revealNote = ref<string | null>(null);
  /** The text the feed is narrowed by: '' is no search; applied 150 ms after the last key. Not remembered. */
  const search = ref('');
  /** The search field stands in the head's place. Not remembered. */
  const searching = ref(false);
  /** The card the gallery should select and scroll to once its project is open («Відкрити в колекції», 3.148); the page sets it, the gallery clears it; not remembered. */
  const revealFrame = ref<RevealRequest | null>(null);

  watch([rowHeight, grouped, filter, author], () => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          rowHeight: rowHeight.value,
          grouped: grouped.value,
          filter: STORED_FILTERS[filter.value] ?? filter.value,
          author: author.value,
        }),
      );
    } catch {
      // private window or blocked storage: the view is simply not remembered
    }
  });

  return { rowHeight, grouped, filter, author, search, searching, revealNote, revealFrame };
});
