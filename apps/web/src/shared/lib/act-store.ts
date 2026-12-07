import { HISTORY_DEPTH } from '@onart/contracts';
import { defineStore } from 'pinia';
import { computed } from 'vue';

import { createJournals } from './act-journal.ts';
import {
  boundGroup,
  DEAD_REASONS,
  killAct,
  killFramesRows,
  newestRows,
  pushAct,
} from './act-history.ts';
import { shownSide } from './side.ts';

import type { ActDirection, ActEntry, ActInput } from './act-history.ts';

/**
 * The action history of this window, a linear journal per side (the keys, the list and the toasts act on the side
 * shown; the page's memory, gone at a reload; nothing is written to disk). Each holds the rows oldest first and runs their flips one at a time and in order. There is no stored cursor: the `done` rows
 * are the past, the `undone` ones (newer than every `done` row) the grey tail, and the boundary is the newest `done` row. Call
 * `recordAct` to add a row (a new act cuts the grey tail for good); the toasts' `showToast` does it for every toast with an `undo`;
 * the keys, the list and the toasts move the boundary through `flipLatest`, `goTo` and `cancelFromToast`
 * (`shared/ui/c-toast-host` wraps them and says what failed). A row may carry a `group` (a mode's visit): a group counts as one row against
 * the depth, `fold` swaps it for one row at the visit's end, and `setFence` keeps the keys' undo inside it while the visit lasts.
 */
export const useActStore = defineStore('acts', () => {
  let depth: number = HISTORY_DEPTH.default;

  /**
   * One journal per side: the user's keys, the list and the toasts act on the side shown, and a row of one side is never in the
   * other's list. The anonymous session's goes at its end (`dropSession`).
   */
  const journals = createJournals(() => depth);
  const both = [journals.normal, journals.session];
  /** The journal of the side the window shows. */
  const here = () => journals[shownSide.value];

  const rows = computed(() => here().rows.value);
  const pulse = computed(() => here().pulse.value);
  const canUndo = computed(() => here().canUndo.value);

  /** Adds a row for an act that has just happened to the shown side's journal (the grey tail goes for good); returns its id. */
  function record(input: ActInput): string {
    const journal = here();
    const entry = journal.stamp(input);
    const pushed = pushAct(journal.rows.value, entry, depth);
    journal.rows.value = input.group === undefined ? pushed : boundGroup(pushed, input.group);
    journal.pulse.value += 1;
    return entry.id;
  }

  /** Holds the depth of each side's journal and drops its oldest rows beyond it now, silently. */
  function setDepth(next: number): void {
    depth = next;
    for (const journal of both) {
      if (journal.rows.value.length > next) {
        journal.rows.value = newestRows(journal.rows.value, next);
      }
    }
  }

  /** Changes the rows (of whichever side) whose id is `id`. */
  function mapRow(id: string, change: (row: ActEntry) => ActEntry): void {
    for (const journal of both) {
      if (journal.rows.value.some((row) => row.id === id)) {
        journal.rows.value = journal.rows.value.map((row) => (row.id === id ? change(row) : row));
      }
    }
  }

  /** Makes a row dead with `reason` (its toast settled and the act became final); a dead row stays as it is. */
  function markDead(id: string, reason: string = DEAD_REASONS.settled): void {
    mapRow(id, (row) => (row.state === 'dead' ? row : killAct(row, reason)));
  }

  /** Frames were deleted for good (a purge, «Очистити кошик»): the rows about them can never flip again. */
  function framesGone(ids: readonly string[]): void {
    for (const journal of both) {
      journal.rows.value = killFramesRows(journal.rows.value, ids);
    }
  }

  /** Changes a live row's label (the panel's burst row names the fields it holds) or the end of its server hold (a redo that took a new hold). */
  function amend(id: string, change: { label?: string; expires?: number }): void {
    mapRow(id, (row) => ({ ...row, ...change }));
  }

  /** Drops the rows of the anonymous session (its end): its acts leave no trace. */
  function dropSession(): void {
    journals.session.rows.value = [];
  }

  /** The side shown's group doors and flips, through the journal that is in force when they are called. */
  return {
    rows,
    pulse,
    canUndo,
    record,
    fold: (group: string, into?: ActInput) => here().fold(group, into),
    setFence: (group: string | null) => {
      here().setFence(group);
    },
    apply: () => {
      here().apply();
    },
    clear: () => {
      here().clear();
    },
    flipLatest: (direction: ActDirection, only?: string) => here().flipLatest(direction, only),
    goTo: (id: string | null) => here().goTo(id),
    cancelFromToast: (id: string) => here().cancelFromToast(id),
    hold: <T>(work: () => Promise<T>) => here().hold(work),
    setDepth,
    markDead,
    framesGone,
    amend,
    dropSession,
  };
});

/**
 * The one door a row enters the history by: call it when the user's act has happened, with the two sides that roll it back and bring it
 * back. A toast with an `undo` calls it by itself (`showToast`), so most acts never call it directly. Returns the row's id.
 */
export function recordAct(input: ActInput): string {
  return useActStore().record(input);
}

/**
 * Runs an act that takes time and records its row at its end (a call, then its toast) as one task of the history's queue: a Ctrl+Z
 * pressed while it runs waits and then meets the row this act made, never the row before it.
 */
export function holdActs<T>(work: () => Promise<T>): Promise<T> {
  return useActStore().hold(work);
}
