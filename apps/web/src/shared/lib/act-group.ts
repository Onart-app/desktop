import { computed, ref, watch } from 'vue';

import { cutTail, foldGroup, groupInForce, newestDone } from './act-history.ts';

import type { ComputedRef, Ref, ShallowRef } from 'vue';
import type { ActEntry, ActInput } from './act-history.ts';

/** What the group doors of the journal read and write in the store. */
export interface GroupStand {
  readonly rows: ShallowRef<readonly ActEntry[]>;
  readonly pulse: Ref<number>;
  /** The group the keys' undo may not leave, or null. */
  readonly fence: Ref<string | null>;
  /** Makes a row of `input` with a fresh id, as `record` does. */
  readonly stamp: (input: ActInput) => ActEntry;
  /** Tells a walk or a flip under way that the journal has moved on, as a recorded row does. */
  readonly moveOn: () => void;
}

/** The doors of the journal that end or fence a group, and the grey tail's drop. */
export interface Groups {
  canUndo: ComputedRef<boolean>;
  fold: (group: string, into?: ActInput) => string | null;
  setFence: (group: string | null) => void;
  apply: () => void;
  clear: () => void;
}

/**
 * A count bumped when a hold of a row in force ends while a fence stands, so a computed value that reads the clock (`canUndo`) looks
 * again: a row that expired no longer counts. The timer is set for the nearest end only while a fence stands.
 */
function expiryTick(rows: GroupStand['rows'], fence: GroupStand['fence']): Ref<number> {
  const tick = ref(0);
  let timer: ReturnType<typeof setTimeout> | undefined;
  function arm(): void {
    clearTimeout(timer);
    timer = undefined;
    const now = Date.now();
    const ends = rows.value.flatMap((row) =>
      row.state === 'done' && row.expires !== undefined && row.expires > now ? [row.expires] : [],
    );
    if (fence.value !== null && ends.length > 0) {
      timer = setTimeout(
        () => {
          tick.value += 1;
          arm();
        },
        Math.min(...ends) - now + 1,
      );
    }
  }
  watch([rows, fence], arm);
  return tick;
}

/**
 * The group doors of the action history (see `useActStore`): `fold` swaps a visit's rows for one, `setFence` keeps the keys' undo
 * inside a visit, `apply` drops the grey tail now, `clear` every row.
 */
export function createGroups(stand: GroupStand): Groups {
  const { rows, pulse, fence } = stand;
  const tick = expiryTick(rows, fence);

  /** Whether the keys' undo has a row to take now: the newest row in effect, and inside the fence while one stands (live: it follows the holds that end). */
  const canUndo = computed(() => {
    const newest = tick.value >= 0 ? newestDone(rows.value, Date.now()) : undefined;
    return newest !== undefined && (fence.value === null || newest.group === fence.value);
  });

  /**
   * Ends a group's rows (the mode's visit is over): they all go, grey and dead ones too. With `into` the one row is recorded where the
   * group stood, but only if some row of the group was in force (nothing in force: no row at all); returns its id, or null when none was
   * made. Without `into` the group just goes and the caller records its own row next (the hand-off's). The fence is not touched.
   */
  function fold(group: string, into?: ActInput): string | null {
    const folded =
      into !== undefined && groupInForce(rows.value, group, Date.now()) > 0
        ? stand.stamp(into)
        : undefined;
    rows.value = foldGroup(rows.value, group, folded);
    pulse.value += 1;
    return folded?.id ?? null;
  }

  /** Keeps the keys' undo inside `group` (the visit that has begun), or lifts the fence with null. */
  function setFence(group: string | null): void {
    fence.value = group;
  }

  /**
   * Drops the grey rows now, as the next act would (the history popover's «Застосувати»): the boundary stays, nothing can be brought back.
   * A walk or a flip under way meets a journal that has moved on.
   */
  function apply(): void {
    if (!rows.value.some((row) => row.state === 'undone')) {
      return;
    }
    rows.value = cutTail(rows.value);
    stand.moveOn();
    pulse.value += 1;
  }

  /** Drops every row now (the history popover's «Очистити»): nothing is left to roll back or bring back. A walk or a flip under way meets a journal that has moved on. */
  function clear(): void {
    rows.value = [];
    stand.moveOn();
    pulse.value += 1;
  }

  return { canUndo, fold, setFence, apply, clear };
}
