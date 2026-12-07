import { defineStore } from 'pinia';
import { computed } from 'vue';

import { useSideList } from './side-list.ts';
import { shownSide } from './side.ts';

import type { Side } from '@onart/contracts';

/** The most notifications the list keeps: the oldest go first, so the list is bounded like the action history. */
export const NOTIFICATIONS_DEPTH = 50;

/**
 * What a notification is: a `failed` thing he must know and delete (a background failure, a failed call, a failed generation), or a
 * `notice`, news of a background end that no other list keeps.
 */
export type NotificationTone = 'failed' | 'notice';

/** What a notification is made of. */
export interface NotificationInput {
  /** What happened, in one line. */
  readonly text: string;
  readonly tone: NotificationTone;
  /** What a press on the row does (opens the section, reloads the page); none: the row only tells. */
  readonly action?: () => void;
  /** The side the news is about; none: the side shown now (a failed call or a toast is about what he is looking at). */
  readonly side?: Side;
}

/** One line of the notifications list: something that happened without his act and that no other list keeps. */
export interface Notification {
  /** The row's id, unique in this window. */
  readonly id: string;
  /** What happened. */
  readonly text: string;
  readonly tone: NotificationTone;
  /** When it last happened (ms). */
  readonly at: number;
  /** How many times it happened in a row. */
  readonly count: number;
  /** The list has not been open since it came (a `notice` only; a `failed` row stays until it is deleted). */
  readonly unread: boolean;
  /** What a press on the row does; none: the row only tells. */
  readonly action?: () => void;
  /** The side it is about: it shows on that side only, and the other side sees only that such rows exist. */
  readonly side: Side;
}

/**
 * What the bell's dot says of the rows: `failed` while a failed row stands (opening the list does not clear it), `news` while only unread
 * notices are left, null otherwise.
 */
export function notificationDot(rows: readonly Notification[]): 'failed' | 'news' | null {
  if (rows.some((row) => row.tone === 'failed')) {
    return 'failed';
  }
  return rows.some((row) => row.unread) ? 'news' : null;
}

/**
 * What happened without his act and has no other list, newest last (the page's memory, gone at a reload; nothing is written to disk). Each
 * row belongs to a side: `rows` are the shown side's, `otherCount` is how many the other side holds (a number, never a word), and the
 * session's go when it ends (`dropSession`).
 * The history keeps his acts and the work lists keep their outcomes; a toast is only the moment, so `showToast` writes here only for a
 * failed call (its `failed` mark) and the background watchers write their ends. A row can only be removed.
 */
export const useNotificationStore = defineStore('notifications', () => {
  const { all, rows, clear, dropSession } = useSideList<Notification>();
  const otherCount = computed(() => all.value.length - rows.value.length);
  let nextId = 1;

  /**
   * Adds the row and returns its id; the same words and tone again right after the newest row add to its count (and make it unread
   * again).
   */
  function notify(input: NotificationInput, now: number = Date.now()): string {
    const side = input.side ?? shownSide.value;
    const newest = all.value.filter((row) => row.side === side).at(-1);
    if (newest?.text === input.text && newest.tone === input.tone) {
      all.value = all.value.map((row) =>
        row === newest
          ? { ...newest, at: now, count: newest.count + 1, unread: input.tone === 'notice' }
          : row,
      );
      return newest.id;
    }
    const row: Notification = {
      id: `note-${String(nextId)}`,
      side,
      text: input.text,
      tone: input.tone,
      at: now,
      count: 1,
      unread: input.tone === 'notice',
      ...(input.action === undefined ? {} : { action: input.action }),
    };
    nextId += 1;
    const mine = all.value.filter((one) => one.side === side);
    const oldest = mine.length >= NOTIFICATIONS_DEPTH ? mine[0] : undefined;
    all.value = [...all.value.filter((one) => one !== oldest), row];
    return row.id;
  }

  /** The list is open: every unread notice becomes read. A failed row is never read, it stays until it is deleted. */
  function read(): void {
    if (rows.value.some((row) => row.unread)) {
      all.value = all.value.map((row) =>
        row.side === shownSide.value && row.unread ? { ...row, unread: false } : row,
      );
    }
  }

  /** Removes one row. */
  function remove(id: string): void {
    all.value = all.value.filter((row) => row.id !== id);
  }

  return { rows, otherCount, notify, read, remove, clear, dropSession };
});

/** The one door the background writes «Сповіщення» by (the watchers, the failed generation); `showToast` uses it for a failed call. */
export function notify(input: NotificationInput): string {
  return useNotificationStore().notify(input);
}
